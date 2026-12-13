# Spotlight

A light a visitor or the host drags onto the table to say "look here" (#1018). The table dims (`dim`) and one circle (`size`, a share of the table's shorter side) stays lit, with a `soft` or `hard` edge. It is `alongside`, as the Sketch is, so it stays on over whatever layer opens.

Where it is lives in the host (`x`, `y`, tier `state`, as the Magnifier's glass), so the projector, the editor, the controller and the phones agree and a recording logs every move. Phones move it with the `point` tool (`cue: false`; the layer draws its own ring in the phone's colour with its animal, from `ANIMAL_EMOJI`, for 2.5 s). The controller's hero is a pad of the table to drag on. The mouse drags the light itself, or with `follow` it follows the mouse. With `phones` off, phone inputs are ignored.

It is dark until someone moves it, so a table that keeps it on at rest opens as usual. It fades after `fade` seconds without a move (0 keeps it on) and comes back on the next move.

Params: `size`, `dim`, `edge`, `fade`, `phones`, `follow`, `x`, `y`. Tool: `point`.
