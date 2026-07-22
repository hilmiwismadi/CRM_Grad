import sqlite3
c = sqlite3.connect("D:/Hilmi/Coding/OpsMastermind/crm-dashboard/crm.db")
c.execute("INSERT INTO contact_nodes (lead_id, name, phone, role) VALUES (487, 'Yahya', '085777320996', 'main_contact')")
c.execute("UPDATE leads SET current_phone='085777320996', current_name='Yahya' WHERE id=487")
c.commit()
print("Added Yahya contact node + reset current contact")
c.close()
