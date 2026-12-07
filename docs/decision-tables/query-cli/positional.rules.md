| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | tool_design = no_design | usage: takes only flags |  | 2 |
| 2 | position = first; tool_design = takes_board; design_flag = absent | board |  | 1 |
| 3 | position = first; tool_design = takes_board; design_flag = present | usage: board given twice |  | 1 |
| 4 | position = first; tool_design = takes_design; design_flag = absent | design |  | 1 |
| 5 | position = first; tool_design = takes_design; design_flag = present | usage: design given twice |  | 1 |
| else | everything else | usage: unexpected argument |  | |

12 cells became 5 rules plus a default
