from db import init_db, create_template, list_templates


TEMPLATES = [
    {
        "name": "2A: First Intro",
        "category": "first_contact",
        "message": (
            "Permisi kak, apakah benar ini kontak salah satu panitia dari {event_title} tahun {event_year}?"
        ),
        "variables": "event_title,event_year",
        "llm_context": (
            "INTENT: Memverifikasi bahwa kontak yang dihubungi benar panitia event tersebut. "
            "Ini adalah first contact, jadi tone harus sopan dan ringan. "
            "Jangan langsung langsung pitch kerjasama."
        ),
    },
    {
        "name": "2B: Contact Hunt",
        "category": "contact_hunt",
        "message": (
            "Kami tertarik untuk berkerja sama dengan event {event_title}, "
            "apakah kami bisa meminta kontak panitia ini terutama pada sponsor/partnership?"
        ),
        "variables": "event_title",
        "llm_context": (
            "INTENT: Meminta kontak tim sponsorship/partnership dari event. "
            "Di tahap ini kita sedang berkomunikasi dengan 2nd hand contact (panitia tahun lalu). "
            "Jika ditanya balik 'siapa ya?' atau 'mau kerjasama apa?', berikan penjelasan singkat."
        ),
    },
    {
        "name": "2B_R: Explain Roetix",
        "category": "contact_hunt",
        "message": (
            "Kami dari platform roetix.com yang berupa web registrasi lomba dan event konser. "
            "Kerja sama yang kami tawarkan adalah fresh-money sebesar 500k-3juta "
            "tergantung skala jumlah pendaftar, dan kontraprestasi yang kami mau adalah "
            "pendaftaran event {event_title} menggunakan platform kita."
        ),
        "variables": "event_title",
        "llm_context": (
            "INTENT: Menjelaskan value proposition Roetix saat ditanya bentuk kerjasama. "
            "Jelaskan dengan singkat dan friendly, jangan terlalu sales-y. "
            "Sebutkan benefit untuk panitia (uang segar, platform gratis)."
        ),
    },
    {
        "name": "3A: First Hand Intro",
        "category": "main_contact",
        "message": (
            "Permisi kak, apakah benar ini kontak salah satu panitia dari {event_title} tahun ini? "
            "Kami mendapat kontak dari kak {prev_contact_name}."
        ),
        "variables": "event_title,prev_contact_name",
        "llm_context": (
            "INTENT: Perkenalan ke 1st hand contact (panitia tahun ini) dengan menyebutkan "
            "dari siapa kita mendapat kontak (social proof). Tone sopan dan profesional."
        ),
    },
    {
        "name": "3B: First Hand Pitch",
        "category": "main_contact",
        "message": (
            "Kami tertarik untuk berkerja sama dengan event {event_title}. "
            "Kami dari platform roetix.com yang berupa web registrasi lomba dan event konser. "
            "Kerja sama yang kami tawarkan adalah fresh-money sebesar 500k-3juta "
            "tergantung skala jumlah pendaftar. "
            "Apakah panitia tahun ini terbuka terhadap hal tersebut?"
        ),
        "variables": "event_title",
        "llm_context": (
            "INTENT: Pitch kerjasama ke 1st hand contact. "
            "Angka 500k-3juta sudah di-mention, tone optimis tapi tidak pushy. "
            "Buka pintu untuk diskusi lebih lanjut (gmeet)."
        ),
    },
    {
        "name": "NEG: Negotiation Follow-Up",
        "category": "negotiation",
        "message": (
            "Halo kak {prev_contact_name}, bagaimana untuk tindak lanjut kerjasama {event_title}? "
            "Apakah ada pertanyaan yang bisa kami bantu?"
        ),
        "variables": "prev_contact_name,event_title",
        "llm_context": (
            "INTENT: Follow-up setelah pitch awal dikirim. "
            "Tanyakan apakah ada pertanyaan, dan offer untuk setup gmeet untuk bahas detail. "
            "Tone friendly dan helpful, tidak pushy."
        ),
    },
]


def seed_templates():
    init_db()
    existing = list_templates()
    existing_names = {t["name"] for t in existing}

    created = 0
    for tpl in TEMPLATES:
        if tpl["name"] in existing_names:
            continue
        create_template(tpl)
        created += 1
        print(f"  [OK] {tpl['name']}")

    if created == 0:
        print("  No new templates to seed.")
    else:
        print(f"\n  Seeded {created} template(s).")


if __name__ == "__main__":
    seed_templates()
