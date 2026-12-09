| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | tool_schematic = no_schematic | usage: takes only flags |  | 2 |
| 2 | position = first; tool_schematic = takes_board; schematic_flag = absent | board |  | 1 |
| 3 | position = first; tool_schematic = takes_board; schematic_flag = present | usage: board given twice |  | 1 |
| 4 | position = first; tool_schematic = takes_schematic; schematic_flag = absent | schematic |  | 1 |
| 5 | position = first; tool_schematic = takes_schematic; schematic_flag = present | usage: schematic given twice |  | 1 |
| else | everything else | usage: unexpected argument |  | |

12 cells became 5 rules plus a default
