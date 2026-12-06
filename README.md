# Billuminate

Your bijli bill, finally makes sense. Reads a K-Electric, LESCO or IESCO electricity bill from a photo, extracts every figure, and answers questions about it in plain English.

- **Live app:** _Vercel URL goes here_
- **Full README (setup, commands, AI usage, design decisions):** [`source/README.md`](source/README.md)
- **Generated results:** [`output/level1.csv`](output/), [`output/level2.csv`](output/)
- **Demo video:** [`demo/`](demo/)

Generate the CSVs:

```bash
cd source && npm ci && cp .env.example .env.local   # fill OPENROUTER_API_KEY and OPENROUTER_MODEL
npm run generate -- --bills ./data/test/bills --templates ./data/test/csv --out ../output
```
