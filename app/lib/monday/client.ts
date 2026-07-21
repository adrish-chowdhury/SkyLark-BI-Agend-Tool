const MONDAY_API_URL = "https://api.monday.com/v2";
const API_VERSION = "2024-10";

interface MondayGraphQLError {
  message: string;
  extensions?: Record<string, unknown>;
}

interface MondayResponse<T> {
  data?: T;
  errors?: MondayGraphQLError[];
}

function getToken(): string {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) {
    throw new Error("MONDAY_API_TOKEN is not set in the environment.");
  }
  return token;
}

/**
 * Low-level GraphQL request against monday.com's API v2, with retry on
 * rate-limit (429 / complexity budget) responses since seeding creates
 * hundreds of items in quick succession.
 */
export async function mondayRequest<T = unknown>(
  query: string,
  variables?: Record<string, unknown>,
  retries = 6
): Promise<T> {
  const res = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: {
      Authorization: getToken(),
      "Content-Type": "application/json",
      "API-Version": API_VERSION,
    },
    body: JSON.stringify({ query, variables }),
  });

  if (res.status === 429 && retries > 0) {
    await new Promise((r) => setTimeout(r, 1500));
    return mondayRequest<T>(query, variables, retries - 1);
  }

  const json = (await res.json()) as MondayResponse<T>;

  if (json.errors?.length) {
    const complexityError = json.errors.find((e) =>
      e.message.toLowerCase().includes("complexity")
    );
    if (complexityError && retries > 0) {
      // The complexity budget resets on a per-minute window — a short
      // fixed backoff isn't enough, so wait out most of the window.
      console.log(`  [complexity budget exhausted, waiting 65s to reset... ${retries} retries left]`);
      await new Promise((r) => setTimeout(r, 65000));
      return mondayRequest<T>(query, variables, retries - 1);
    }
    throw new Error(
      `monday.com API error: ${json.errors.map((e) => e.message).join("; ")}`
    );
  }

  if (!json.data) {
    throw new Error("monday.com API returned no data.");
  }

  return json.data;
}

export interface MondayColumn {
  id: string;
  title: string;
  type: string;
}

export interface MondayItem {
  id: string;
  name: string;
  column_values: { id: string; text: string | null; value: string | null }[];
}

/** Read-only fetch of every item on a board, paginated via cursor. */
export async function fetchBoardItems(boardId: string): Promise<{
  columns: MondayColumn[];
  items: MondayItem[];
}> {
  const columnsData = await mondayRequest<{
    boards: { columns: MondayColumn[] }[];
  }>(
    `query($boardId: ID!) {
      boards(ids: [$boardId]) {
        columns { id title type }
      }
    }`,
    { boardId }
  );
  const columns = columnsData.boards[0]?.columns ?? [];

  const items: MondayItem[] = [];
  let cursor: string | null = null;

  do {
    const page: {
      boards: {
        items_page: {
          cursor: string | null;
          items: MondayItem[];
        };
      }[];
    } = await mondayRequest(
      `query($boardId: ID!, $cursor: String) {
        boards(ids: [$boardId]) {
          items_page(limit: 100, cursor: $cursor) {
            cursor
            items {
              id
              name
              column_values { id text value }
            }
          }
        }
      }`,
      { boardId, cursor }
    );
    const itemsPage = page.boards[0]?.items_page;
    if (!itemsPage) break;
    items.push(...itemsPage.items);
    cursor = itemsPage.cursor;
  } while (cursor);

  return { columns, items };
}
