| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | scope = names-absent | governs nothing |  | 7 |
| 2 | kind = Width or Clearance or DiffPairsRouting or Length; scope = all; other = all | defaults |  | 4 |
| 3 | kind = Width or Clearance or DiffPairsRouting or Length; scope = names; other = all | named |  | 4 |
| 4 | kind = MatchedLengths; scope = names; value = length | match group |  | 1 |
| else | everything else | not stated |  | |

80 cells became 4 rules plus a default
