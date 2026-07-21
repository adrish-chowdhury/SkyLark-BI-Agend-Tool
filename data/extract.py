import openpyxl, os, json, datetime

base = r'C:\Users\ADRISH CHOWDHURY\Downloads'
out_dir = os.path.dirname(os.path.abspath(__file__))

def serialize(v):
    if v is None:
        return None
    if isinstance(v, datetime.datetime):
        return v.date().isoformat()
    if isinstance(v, datetime.date):
        return v.isoformat()
    if isinstance(v, str):
        s = v.strip()
        return s if s != '' else None
    return v

def extract(fname, header_row_idx, out_name):
    wb = openpyxl.load_workbook(os.path.join(base, fname), data_only=True)
    ws = wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    header = [h.strip() if isinstance(h, str) else h for h in rows[header_row_idx]]
    records = []
    for r in rows[header_row_idx+1:]:
        if all(c is None for c in r):
            continue
        rec = {}
        for k, v in zip(header, r):
            if k is None:
                continue
            rec[k] = serialize(v)
        records.append(rec)
    with open(os.path.join(out_dir, out_name), 'w', encoding='utf-8') as f:
        json.dump(records, f, ensure_ascii=False, indent=2)
    print(out_name, '->', len(records), 'records,', len(header), 'columns')
    return header

h1 = extract('Deal funnel Data.xlsx', 0, 'deals.json')
h2 = extract('Work_Order_Tracker Data.xlsx', 1, 'work_orders.json')
print('DEALS COLUMNS:', h1)
print('WO COLUMNS:', h2)
