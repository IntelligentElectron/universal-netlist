| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | reaches = end | joins end |  | 12 |
| 2 | reaches = neither | joins neither |  | 12 |
| 3 | reaches = both; board = altium / other | joins both |  | 8 |
| 4 | copper = other; reaches = both | joins both |  | 2 |
| 5 | copper = track; reaches = both; board = kicad; nearer = end | joins end |  | 1 |
| else | everything else | joins start |  | |
