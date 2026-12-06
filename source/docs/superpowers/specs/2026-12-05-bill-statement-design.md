# Bill page: one fixed statement (design, approved 2026-12-05)

## Why
The owner felt the read-bill page mixed warnings, facts and actions with no order: red and black sentences side by side, a vague "compare the values below" warning, and fields that appear on one bill but not another. People should understand their bill without first learning the page.

## Goals
- The same sections, in the same order, on every bill. A missing value is shown as "Not on this bill" in its usual place. It never disappears.
- Basics first, details next, chat last.
- Every visual difference (size, colour, weight, spacing, container) carries one meaning.
- A sum that doesn't add up shows the exact numbers.
- No false alarms: LESCO/IESCO add the FPA after the "Net Electricity Charges" subtotal, and a credit larger than the bill is printed as 0 payable. The checks accept both.

## Non-goals
- No change to extraction, prompts, the CSV outputs or the chat engine.

## Approaches considered
1. Keep cards and fix the copy only: cheap, but the order and colour stay muddled.
2. **One "statement" sheet beside the original image (chosen).** The right column becomes a clean rewrite of the bill, in a fixed order, next to the photo that proves it.
3. Tabs per topic: hides content and needs learning, which is what the owner rejected.

## Order (every bill)
1. **Pay:** amount, due date, late amount and its extra cost, company, month, issue date.
2. **At a glance:** six fixed tiles: units used, this month's bill, taxes, earlier bills, meter readings, tariff and load.
3. **Where the money goes:** one bar: electricity + taxes (+ FPA billed separately) (+ unpaid dues) = amount to pay, with the full line tables one tap away.
4. **Your usage:** one sentence plus the history chart, or a line saying it isn't printed.
5. **Does the bill add up:** a pass line, or each failing sum with its numbers.
6. **All extracted data:** folded, for the Level 1 JSON.
7. **Ask about this bill:** outside the sheet, because it's an action, not bill content.

## Visual rules (each difference has a reason)
- **Volt yellow** means "this bill / what you pay": the payable highlight and this month's bar in the chart. Nowhere else.
- **Alert red** means money you lose or owe (late cost, unpaid dues) or a sum that fails.
- **Green** means money in your favour (credit) or a sum that passes.
- **All other text** is ink (facts) or ink-2 (explanations). Ink-3 is reserved for "Not on this bill".
- **Size steps:** pay amount 40/30px (the one action); tile values 22px mono (the facts you compare with the image); section titles 18px semibold; body 15–16px; labels and notes 13–14px.
- **Numbers** are always mono and tabular, so they line up and read like the printed bill.
- **Containers:** one white sheet for the bill content, with sections separated by hairlines. A separate container marks a different job (the chat). No card per section.
- **Spacing:** 28px inside sections and 0 between them (the hairline is the boundary); 12px from a title to its content.
- **Motion:** only the payable highlight draws once on load.
