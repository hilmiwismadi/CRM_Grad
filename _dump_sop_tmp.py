import sqlite3

conn = sqlite3.connect("crm.db")
tables = ["sop_folders", "sop_articles", "sop_steps"]
with open("_sop_sync_tmp.sql", "w", encoding="utf-8") as f:
    f.write("BEGIN TRANSACTION;\n")
    for t in tables[::-1]:
        f.write(f"DELETE {'FROM'} {t};\n")
    for line in conn.iterdump():
        if any(line.startswith(f'INSERT INTO "{t}"') or line.startswith(f"INSERT INTO {t}") for t in tables):
            f.write(line + "\n")
    f.write("COMMIT;\n")
print("wrote _sop_sync_tmp.sql")
