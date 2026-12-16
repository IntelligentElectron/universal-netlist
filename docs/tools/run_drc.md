# run_drc

Check a board's copper for the defects that are wrong on any board, whatever its rules: opens, shorts, dangling tracks and vias, copper off the board, overlapping holes and isolated pours.

## Description

Every check states a fact about the copper and compares nothing with a number: it reads no clearance, width or length from the file and assumes no fabricator. A board that passes can still break its own rules; the rules are in `get_board_rules`, and a gap between two things is measured by `query_board_distance`.

| Check            | The fact it reports                                        | Each entry holds                                                     |
| ---------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| `open`           | A net whose pins the copper does not all join              | The net and its separate groups of pins                              |
| `short`          | Copper of two nets touching on a layer                     | The two nets, the layer, the two objects and a point they share      |
| `dangling_track` | A track end that touches no other copper                   | The net, the layer and the end                                       |
| `dangling_via`   | A via joined to copper of its net on fewer than two layers | The net, the via's position and the layers it does join              |
| `off_board`      | Copper outside the board outline or over a cutout          | The object, the layer and a point of it off the board                |
| `hole_overlap`   | Two holes that overlap                                     | The two holes, each with its pad or via and position, and a point    |
| `isolated_pour`  | A piece of pour that touches no other copper of its net    | The net, the layer, the area in square micrometres and a point in it |

Copper is the copper the board has:

- A pour is read as the file stores it; nothing is refilled. A pour not refilled since its last edit is checked as it stands, and the answer's note says so. A KiCad zone saved with no fill pours no copper: the note names each such zone's net and layers, since its net may show as open until the zone is filled. A board with no tracks, vias or pours says so in a note.
- A pad is the figure its padstack has on each layer. On a layer that leaves out unconnected pads, a pad with nothing joined to it there is left out.
- On a layer drawn in the negative, copper is the plane less what the layer draws and less each hole's antipad or thermal. A plated hole is joined by the plane copper its wall touches.
- Copper touches where the gap is zero, with half a micrometre of slack for the rounding of a file.
- A track end is joined where its round end, a circle of the track's width, touches other copper, whatever that copper's net: an end on copper of another net is a `short`, not an end in nothing. On a KiCad board a short track drawn on top of one other track, with both its ends inside that track's copper, is reported at one end, as KiCad reports it. On any other board such a track is joined at both ends, as Altium's own check reads it.
- A via, and a pad with a plated hole, joins every layer it has copper on. The pads of one pin are one place: a pin drawn as several pads is not open between them.
- Copper on no net (a footprint's drawn copper, a track or a via the file puts on no net) joins the net it touches. A connected piece of it that touches two nets shorts them. A track on no net has no net to dangle from and is not checked by `dangling_track`. An entry names no `net` for copper on no net.
- Two nets a net tie joins touch inside the tie's pads on purpose and are no short. KiCad's `net_tie_pad_groups` and Altium's Net Tie component kind state the tie.
- An outline layer's closed figures are the board, and a figure inside an odd number of others is a cutout: a figure drawn twice, or two that overlap, add up to one board. If the outline leaves more than half of the components off the board, it is not read with confidence: `off_board` does not run, and the note says so.
- An outline layer that draws the board as an open line states no area; with no closed outline `off_board` does not run, and the note says so. Where several outline layers each state the board, copper is off the board only where every one of them puts it off. Copper on no net wholly outside the board (a title, a drill chart beside it) is artwork and is not reported, nor is a track on no net drawn along the board edge, the outline itself drawn in copper.

Two items that state the same finding (two ends of one track at one point) give one entry.

## Input Parameters

| Parameter     | Type     | Required | Default     | Description                                                 |
| ------------- | -------- | -------- | ----------- | ----------------------------------------------------------- |
| `board`       | string   | Yes      | -           | Path to the board, as returned by `list_boards`             |
| `checks`      | string[] | No       | every check | The checks to run, by the names in the table above          |
| `max_results` | number   | No       | 50          | Violations to return; a larger value than 100 counts as 100 |
| `offset`      | number   | No       | 0           | Index of the first violation to return, from `nextOffset`   |

## Response

With `max_results: 4`:

```json
{
  "board": "/designs/CM5_MINIMA_3.kicad_pcb",
  "checks": {
    "open": 0,
    "short": 0,
    "dangling_track": 0,
    "dangling_via": 3,
    "off_board": 0,
    "hole_overlap": 2,
    "isolated_pour": 1
  },
  "violationCount": 6,
  "violations": [
    {
      "check": "dangling_via",
      "net": "/CM5/PWR_BUT",
      "at": [130959.4, -65559.5],
      "layers": ["F.Cu"]
    },
    { "check": "dangling_via", "net": "/USB_C.D_P", "at": [85848, -48520.4], "layers": ["F.Cu"] },
    { "check": "dangling_via", "net": "+BATT", "at": [81450, -72500], "layers": ["In3.Cu"] },
    {
      "check": "hole_overlap",
      "holes": [
        { "kind": "pad", "refdes": "Module301", "at": [127250, -77600] },
        { "kind": "pad", "refdes": "Module302", "at": [127250, -77600] }
      ],
      "at": [127250, -77600]
    }
  ],
  "notes": [
    "Pours are read as the file stores them; a pour not refilled since its last edit is checked as it stands.",
    "violations shows entries 1-4 of 6. Pass offset=4 for the next page."
  ],
  "nextOffset": 4
}
```

`checks` holds the true count of each check that ran, whatever the page holds; `violationCount` is their sum. Violations come check by check in the order of the table. Positions are in micrometres, with y up; every violation has a point that `render_board` can be pointed at. An object is a `track`, `pour`, `via`, `pad` or `drawn` copper, with its net (no `net` for copper on no net), its pin as `refdes.pin` or its component, and its position where it has one.

**Errors:**

```json
{
  "error": "Invalid arguments for run_drc: Each item of \"checks\" is one of 'open', 'short', 'dangling_track', 'dangling_via', 'off_board', 'hole_overlap', 'isolated_pour', not 'clearance'. The arguments are: board (required), checks, max_results, offset."
}
```

## Compared with KiCad

KiCad's rule check reports these same facts, so on the sixteen KiCad fixture boards each check was compared with it: `kicad-cli pcb drc` for the report, and KiCad's own Python API where the report stops at 199 findings of a kind (`scripts/board-drc-vs-kicad.ts`).

- **open.** The nets reported are the nets with pins that KiCad leaves unjoined, net for net (255 nets on five boards). KiCad also counts pieces of copper with no pin, three nets: two tracks wholly off the board and one lone via, which `off_board`, `dangling_track` and `dangling_via` report. The islands of each net equal KiCad's missing connections plus one, except where KiCad's ratsnest asks to join two pads of one pin (15 connections on one board), where a track overlaps a pad by 40 micrometres without its end inside it (KiCad joins copper only at the end points of tracks; 1), and at a via KiCad backdrills and machines, which the document does not state (1).
- **short.** Equal on 14 boards. KiCad files a short as "shorting items", or as a clearance of zero between items of two nets (a via inside a stale pour); both are counted. On one board KiCad reports a track on no net that touches a pad as a short four times; the tool reports the two pairs of nets those tracks bridge. On one board KiCad reports four shorts at the pads of net ties, where its exception depends on the point its collision routine picks; the tool lets the tied nets touch inside the tie's pads.
- **dangling_track.** KiCad reports 55 tracks on the sixteen boards; the tool reports an end of 53 of them and nothing else. The two it leaves out are tracks on no net, which it does not check. On 396 more KiCad boards of the corpus KiCad reports 342 tracks and the tool finds 331 of them, with the two in full agreement on 385 boards. The 11 others are four tracks on no net, and seven short arcs that lie wholly inside a pad or a via: KiCad measures an arc to a pad from outline to outline and so reads the arc as apart from the pad it lies in, and the same track drawn as a straight segment is not reported. The tool reports one track KiCad does not, a track drawn round to where it starts and joined to nothing. On a panel of ten copies of one board KiCad reports the same track ten times, once for each copy; the tool reports each copy's track.
- **dangling_via.** Equal on all sixteen boards (474 vias).
- **off_board.** KiCad reports no copper at zero distance from the edge on any of the boards. The tool also reports two tracks of one board that lie wholly outside the outline, 14 mm past it; KiCad measures copper to the edge only within its edge clearance.
- **hole_overlap.** Equal: three pairs of co-located holes on two boards.
- **isolated_pour.** Equal: one isolated fill on one board.

## Notes

- Allegro, Altium, IPC-2581 and ODB++ boards have no reference tool here. A finding on them is what the document states: a board exported with some of its copper layers left out has opens and dangling vias on the layers that remain.
- A board with planes takes longest: the copper of a negative layer is worked out with each hole's antipad or thermal, which takes seconds per plane with thousands of holes.
- Copper of a component's body, keep-outs and silkscreen are not checked; neither is anything measured against a rule.
