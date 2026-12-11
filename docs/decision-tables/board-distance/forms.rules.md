| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | from = unknown; copper_layer = omitted / named | refused: from |  | 14 |
| 2 | from = point / pin / component / net / at / outline; to = unknown; copper_layer = omitted / named | refused: to |  | 12 |
| 3 | from = pin / component / net / at; to = at; copper_layer = omitted / named | copper projected holeToCopper |  | 8 |
| 4 | from = pin / component / at; to = component; copper_layer = omitted / named | center copper projected holeToCopper |  | 6 |
| 5 | from = outline; to = pin / component / at; copper_layer = omitted / named | copper projected |  | 6 |
| 6 | from = pin / component / net / at; to = component / outline; copper_layer = named | copper projected holeToCopper |  | 5 |
| 7 | from = pin / component / net / at; to = net; copper_layer = named | copper projected hole holeToCopper |  | 4 |
| 8 | from = pin / at; to = pin; copper_layer = omitted / named | center copper projected holeToCopper routed |  | 4 |
| 9 | from = pin / component / at; to = point / pin; copper_layer = named | center copper projected holeToCopper |  | 4 |
| 10 | from = pin / component / net / at; to = net; copper_layer = omitted | copper copperByLayer projected hole holeToCopper |  | 4 |
| 11 | from = pin / component / net / at; to = outline; copper_layer = omitted | copper copperByLayer projected holeToCopper |  | 4 |
| 12 | from = point / outline; to = outline; copper_layer = omitted / named | copper |  | 4 |
| 13 | from = point; to = pin / component; copper_layer = omitted / named | center copper projected |  | 4 |
| 14 | from = point / net / outline; to = pin / net; copper_layer = named | copper projected holeToCopper |  | 3 |
| 15 | from = pin / component / at; to = point; copper_layer = omitted | center copper copperByLayer projected holeToCopper |  | 3 |
| 16 | from = net; to = pin / component; copper_layer = omitted | copper projected holeToCopper |  | 2 |
| 17 | from = point; to = at; copper_layer = omitted / named | copper projected |  | 2 |
| 18 | from = point / outline; to = net; copper_layer = omitted | copper copperByLayer projected holeToCopper |  | 2 |
| 19 | from = outline; to = point; copper_layer = omitted / named | copper |  | 2 |
| 20 | from = point; to = point; copper_layer = omitted / named | center copper |  | 2 |
| 21 | from = net; to = point; copper_layer = named | copper projected holeToCopper |  | 1 |
| 22 | from = component; to = pin; copper_layer = omitted | center copper projected holeToCopper |  | 1 |
| 23 | from = net; to = point; copper_layer = omitted | copper copperByLayer projected holeToCopper |  | 1 |
| else | everything else | refused: copper_layer |  | |

147 cells became 23 rules plus a default
