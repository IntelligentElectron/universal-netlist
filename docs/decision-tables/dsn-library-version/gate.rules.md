| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | version = older | refused naming the version and asking to re-save |  | 3 |
| 2 | version = unknown / tested / untested; rest_of_parse = refuses | the refusal as written |  | 3 |
| 3 | version = unknown / tested; rest_of_parse = throws | a plain statement that the design could not be read |  | 2 |
| 4 | version = untested; rest_of_parse = throws | that statement naming the untested version |  | 1 |
| else | everything else | netlist |  | |

12 cells became 4 rules plus a default
equivalent values of version: unknown = tested
