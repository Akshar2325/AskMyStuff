"""The few words that the app itself puts into a file, in the languages of the website."""

WORDS = {  # sources, page, pages, made with
    "en": ("Sources", "page {}", "pages {} to {}", "Made with AskMyStuff"),
    "hi": ("स्रोत", "पेज {}", "पेज {} से {}", "AskMyStuff से बनाया गया"),
    "gu": ("સ્રોત", "પેજ {}", "પેજ {} થી {}", "AskMyStuff થી બનાવેલ"),
    "es": ("Fuentes", "página {}", "páginas {} a {}", "Hecho con AskMyStuff"),
    "fr": ("Sources", "page {}", "pages {} à {}", "Créé avec AskMyStuff"),
    "de": ("Quellen", "Seite {}", "Seiten {} bis {}", "Erstellt mit AskMyStuff"),
    "nl": ("Bronnen", "pagina {}", "pagina’s {} tot {}", "Gemaakt met AskMyStuff"),
    "pt": ("Fontes", "página {}", "páginas {} a {}", "Feito com AskMyStuff"),
    "zh": ("来源", "第 {} 页", "第 {} 至 {} 页", "由 AskMyStuff 制作"),
    "ja": ("出典", "{} ページ", "{}～{} ページ", "AskMyStuff で作成"),
}


def words_of(language: str) -> tuple[str, str, str, str]:
    return WORDS.get(language, WORDS["en"])
