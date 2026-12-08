| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | hole = none | nothing |  | 24 |
| 2 | hole = round; record = holds-plane-values; style = direct | antipad |  | 4 |
| 3 | hole = round; record = holds-plane-values; style = not-connected; net = no-net | antipad |  | 2 |
| 4 | hole = round; record = holds-plane-values; style = not-connected; net = on-a-net | antipad, counted as a plane connection |  | 2 |
| 5 | hole = round; record = holds-plane-values; style = relief; relief = four-spokes | antipad and thermal |  | 2 |
| 6 | hole = round; record = holds-plane-values; relief = other; net = no-net | antipad |  | 1 |
| 7 | hole = round; record = holds-plane-values; style = relief; relief = other; net = on-a-net | antipad, counted as a plane connection |  | 1 |
| else | everything else | nothing, counted as a plane hole |  | |

72 cells became 7 rules plus a default
