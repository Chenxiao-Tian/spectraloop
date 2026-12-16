"""Bundle a single, network-independent HTML document for GitHub Pages and file://."""
import json


def render(root, records, report):
    def serialize(value):
        return json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")

    ui = root/"ui"
    page = (ui/"index.html").read_text(encoding="utf-8")
    data = "const RUN = "+serialize(report)+";\nconst DATA = "+serialize(records)+";"
    for name in ("style.css", "engine.js", "app.js"):
        page = page.replace("/* "+name+" */", (ui/name).read_text(encoding="utf-8"))
    page = page.replace("/* data */", data)
    (root/"docs").mkdir(exist_ok=True)
    (root/"docs"/"index.html").write_text(page, encoding="utf-8")
