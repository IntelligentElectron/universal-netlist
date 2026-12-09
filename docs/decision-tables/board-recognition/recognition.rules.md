| # | When | Outcome | Next | Cells |
|---|---|---|---|---|
| 1 | extension = board.json / BOARD.JSON; content = universal_board | Universal Board |  | 2 |
| 2 | extension = brd / BRD; content = allegro_magic | Cadence Allegro |  | 2 |
| 3 | extension = kicad_pcb / KICAD_PCB; content = kicad_board | KiCad |  | 2 |
| 4 | extension = pcbdoc / PcbDoc; content = altium_board | Altium Designer |  | 2 |
| 5 | extension = xml / XML; content = ipc2581_root | IPC-2581 |  | 2 |
| 6 | extension = zip / ZIP; content = odb_zip | ODB++ |  | 2 |
| 7 | extension = tgz / tar.gz; content = odb_tgz | ODB++ |  | 2 |
| 8 | extension = tar; content = odb_tar | ODB++ |  | 1 |
| else | everything else | not listed |  | |

272 cells became 8 rules plus a default
equivalent values of extension: brd = BRD
equivalent values of extension: xml = XML
equivalent values of extension: pcbdoc = PcbDoc
equivalent values of extension: kicad_pcb = KICAD_PCB
equivalent values of extension: board.json = BOARD.JSON
equivalent values of extension: zip = ZIP
equivalent values of extension: tgz = tar.gz
equivalent values of content: eagle_xml = eagle_binary = kicad_legacy_text = empty = altium_other_compound = altium_ascii = git_lfs_pointer = other_zip = other_gzip
