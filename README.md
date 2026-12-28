# Vertical Market Intelligence Platform

Market research on 22 US verticals, 100 companies and 129 funding rounds, with a source link and a checked date for every verified fact. Explore it as an interactive 3D brain, a table, side-by-side comparisons or a printable study.

**[Open the live site](https://louieespo609-web.github.io/vertical-market-intelligence/)**

![All 22 verticals shown as a 3D brain, one dot per entry](assets/brain.jpg)

## What you can do

- **Explore the brain.** Each dot is a fact, company, funding round, watchlist entry or live result. Click one to see its source and what it connects to.
- **Open a vertical.** Market facts, value chain, companies by stage, funding timeline and watchlist.
- **Compare.** Put up to four companies side by side, or rank sectors by official sales and job growth.
- **Score.** Rank companies on six measures and change the weights yourself. It sorts research; it is not investment advice.
- **Make a study PDF.** Turn any vertical or company into a report with numbered sources.
- **Search.** Press Ctrl K and try `unverified funding` or `table of company by status`.

| Companies in a vertical | Adjustable ranking |
| --- | --- |
| ![Construction companies grouped by funding stage](assets/companies.jpg) | ![Companies ranked by weighted score](assets/score.jpg) |

## The data

| | Count |
| --- | --- |
| Verticals: the 20 standard US industry sectors, plus space and drone defense | 22 |
| Companies | 100 |
| Funding rounds | 129 |
| Verified entries, each with a source and date | 1,482 |
| Unverified entries, marked as such | 43 |
| Blank entries, shown as blank | 345 |

- Nothing is guessed. An unknown value stays blank, and blanks never count as zero.
- Facts were checked on December 23 and 24, 2026. They do not update by themselves.
- Sales figures come from the US Census Bureau and job figures from the Bureau of Labor Statistics, saved with the site on December 26, 2026.
- The live feed asks free public sources from your browser: Hacker News, USAspending, Federal Register, OpenAlex, Crossref, GitHub, Wikipedia, Wikidata, ClinicalTrials.gov, Internet Archive and Open Library. Results are marked as outside leads, never as facts. A source that is busy or down shows as failed, and the rest keeps working.

## How it is built

Plain HTML, CSS and JavaScript, with WebGL2 for the brain. No framework, no outside libraries, no build step, no server and no keys.

| File | Holds |
| --- | --- |
| `index.html`, `app.js`, `workspace.js` | Page, routing, and the brain and table views |
| `brain.js` | The 3D brain, drawn with WebGL2 |
| `core.js`, `corpus.js` | Reading and checking the data, and linking entries |
| `insight.js`, `pages.js`, `official.js` | Comparison, scoring and official figures |
| `online.js`, `live.js`, `feed.js`, `sources.js`, `relevance.js` | Live sources and filtering |
| `report.html`, `report.js`, `report.css` | Study PDF |
| `data.json` | All research data and saved official figures |
| `tests.html` | 58 checks that run in the browser |

## Run it on your computer

Serve the folder with any static web server, then open it in a browser. Opening `index.html` as a file will not work, because browsers block its data from loading that way.

```
python -m http.server 8000
```

Then open `http://localhost:8000`. The checks are at `http://localhost:8000/tests.html`.

## Credit

Built by Louis Esposito with [Claude Code](https://claude.com/claude-code).
