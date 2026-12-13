---
bump: none
issues: 1145
---

### The controller's layer button and control widgets in named functions

No change in behaviour. The function that builds a layer's button and its open card on the controller was 258 lines; the rail button, the card's head, the hero, the stage and the control rows are now functions of their own. The function that builds one control was 226 lines, a switch with every kind of control written inside it; each kind (slider, options, switch, day presets, plain field, action) is now its own function.
