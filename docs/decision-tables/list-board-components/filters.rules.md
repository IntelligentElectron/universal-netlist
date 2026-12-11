| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | pattern = invalid | refused: invalid pattern |  | 48 |
| 2 | pattern = none / matches / matches_nothing; within = malformed | refused: malformed within |  | 36 |
| 3 | board = placed; pattern = none / matches / matches_nothing; within = empty_area | no match, matchCount 0 |  | 18 |
| 4 | board = placed; pattern = matches_nothing; within = none / overlaps | no match, matchCount 0 |  | 12 |
| 5 | board = placed; pattern = none / matches; within = none / overlaps; detail = full | lists matches with properties |  | 12 |
| 6 | board = placed; pattern = none / matches; within = none / overlaps; detail = summary | lists matches |  | 12 |
| else | everything else | empty list with a note |  | |

192 cells became 6 rules plus a default
equivalent values of pattern: none = matches
equivalent values of side: none = top = bottom
equivalent values of within: none = overlaps
