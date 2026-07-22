import sqlite3
db = "D:/Hilmi/Coding/OpsMastermind/crm-dashboard/crm.db"
c = sqlite3.connect(db)

# 0. Fix contact_phone on Dzaki's incoming messages (use internal_id_map)
# Find internal IDs mapped to lead 485's phones
c.row_factory = sqlite3.Row
mappings = c.execute("SELECT * FROM internal_id_map WHERE lead_id=485 AND lead_phone!=''").fetchall()
for m in mappings:
    mid = m["internal_id"]
    phone = m["lead_phone"]
    cur = c.execute("UPDATE lead_chats SET contact_phone=? WHERE lead_id=485 AND contact_phone=? AND contact_phone!=?", (phone, mid, phone))
    if cur.rowcount > 0:
        print(f"Fixed {cur.rowcount} chats: contact_phone {mid} → {phone}")

# 1. Move chats from lead 486 → 485
cur = c.execute("UPDATE lead_chats SET lead_id=485 WHERE lead_id=486")
print(f"Moved {cur.rowcount} chats to lead 485")

# 2. Add Dzaki as contact_node in lead 485
cur = c.execute("""INSERT INTO contact_nodes (lead_id, name, phone, role, is_first_hand)
             VALUES (485, 'Dzaki', '081809252706', 'panitia_lalu', 0)""")
print(f"Added Dzaki contact node (ID={cur.lastrowid})")

# 3. Delete lead 486
cur = c.execute("DELETE FROM leads WHERE id=486")
print(f"Deleted lead 486 ({cur.rowcount} rows)")

c.commit()

# 4. Verify
lead = c.execute("SELECT * FROM leads WHERE id=485").fetchone()
chats = c.execute("SELECT COUNT(*) FROM lead_chats WHERE lead_id=485").fetchone()[0]
nodes = c.execute("SELECT * FROM contact_nodes WHERE lead_id=485").fetchall()
print(f"\nLead 485: {dict(lead)['event_title']} | phone={dict(lead)['current_phone']} | {chats} chats | {len(nodes)} contacts")
for n in nodes:
    print(f"  - {dict(n)['name'] or dict(n)['phone']} ({dict(n)['role'] or '-'}) [{'1st' if dict(n)['is_first_hand'] else '2nd'} hand]")

# Chat count per contact_phone  
print("\nChats by contact_phone:")
counts = c.execute("SELECT contact_phone, COUNT(*) as cnt FROM lead_chats WHERE lead_id=485 GROUP BY contact_phone ORDER BY cnt DESC").fetchall()
for cnt in counts:
    print(f"  {cnt['contact_phone'] or '(null)'}: {cnt['cnt']} messages")

c.close()
print("\nDone. Delete merge.py after verify.")
