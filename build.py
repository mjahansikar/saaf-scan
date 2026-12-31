"""Combine src/ui.html, src/engine.js and src/sample.jpg into index.html. Run: python3 build.py"""
import base64
sample = base64.b64encode(open("src/sample.jpg", "rb").read()).decode()
page = open("src/ui.html", encoding="utf-8").read().replace("/*ENGINE*/", open("src/engine.js", encoding="utf-8").read())
page = page.replace('<script id="engine"', '<script id="sampleImg" type="text/plain">data:image/jpeg;base64,' + sample + '</script>\n<script id="engine"')
page = page.replace("await(await fetch($('sampleImg').textContent)).blob()", "new Blob([Uint8Array.from(atob($('sampleImg').textContent.split(',')[1]),c=>c.charCodeAt(0))],{type:'image/jpeg'})")
open("index.html", "w", encoding="utf-8").write(page)
