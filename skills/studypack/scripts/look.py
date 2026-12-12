"""The look every study-pack page shares: the reading theme, its fonts, and the tick icon.

The theme itself lives in research-explainer/assets/theme.css (explainer pages build from it too);
hub.py, nav.py, sources.py and code-explainer's topdf.py all read it, so change the look there only.
"""
import os

# The shared reading theme (colours, fonts, widths); see research-explainer/assets/theme.css.
THEME = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "research-explainer", "assets", "theme.css")
FONTS_LINK = ("<link rel=preconnect href='https://fonts.googleapis.com'><link rel=preconnect href='https://fonts.gstatic.com' crossorigin>"
         "<link href='https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700;800&family=Source+Serif+4:ital,opsz,wght@0,8..60,400;0,8..60,600;1,8..60,400&family=JetBrains+Mono:wght@400;600&display=swap' rel=stylesheet>")
CHECK = ('<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" '
         'aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>')
