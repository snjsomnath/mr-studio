// "How this works" in the Format pane (#1024): the boxes visitors read on the controller and
// phones, each a heading and Markdown text. A layer made here has only these; a built-in layer
// shows its own text until the table writes boxes, which then replace it for this table.
import type { InfoBox, LayerManifest } from "@mrstudio/sdk";
import { el } from "../controls.ts";
import { INFO_TITLES, aboutBoxes, markdown } from "../layer-how.ts";
import { icon } from "./icons.ts";
import { setting } from "./settings-list.ts";
import { button } from "./editor.ts";
import type { Editor } from "./editor.ts";
import { opened } from "./format-pane.ts";

const MAX_BOXES = 6;
const MAX_TITLE = 60;
const MAX_TEXT = 1200;

export function infoSection(
  ed: Editor,
  id: string,
  manifest: LayerManifest,
): HTMLElement {
  const fold = setting(
    "button.info",
    "format:button",
    el("details", "ed-fold ed-info"),
  );
  fold.open = opened(ed, "how");
  fold.addEventListener("toggle", () => opened(ed, "how", fold.open));
  fold.append(
    el("summary", undefined, "How this works"),
    el(
      "p",
      "ed-hint",
      "What visitors read under How this works on the controller and phones. Markdown works: **bold**, *italic*, - lists and [words](https://…); links and doi:10.… become links.",
    ),
  );
  const list = el("div", "ed-info-list");
  const own = el("div", "ed-info-own");
  const tools = el("div", "ed-info-tools");
  const add = button("ed-button", "Add a box", "plus");
  const start = button("ed-button", "Start from this layer’s text", "pencil");
  const reset = button("ed-button", "Use the layer’s own text", "reset");
  tools.append(add, start, reset);
  const titles = el("datalist");
  titles.id = `ed-info-titles-${id}`;
  titles.append(
    ...INFO_TITLES.map((value) => Object.assign(el("option"), { value })),
  );
  fold.append(own, list, tools, titles);

  let boxes: InfoBox[] = [];
  let sent = "";
  const ready = () =>
    boxes
      .filter((b) => b.title.trim() && b.text.trim())
      .map((b) => ({ title: b.title.trim(), text: b.text.trim() }));
  const save = () => {
    const info = ready();
    sent = JSON.stringify(info);
    void ed.send("scene.set", {
      layer: id,
      button: { info: info.length ? info : null },
    });
  };

  const draw = () => {
    const layerOwn = aboutBoxes(manifest);
    // The layer's own text, read-only, while the table has written none.
    own.hidden = boxes.length > 0;
    own.replaceChildren();
    if (!boxes.length) {
      if (layerOwn.length) {
        own.append(el("p", "ed-info-label", "The layer’s own text"));
        for (const box of layerOwn) {
          const part = el("div", "ed-info-preview");
          part.append(el("strong", undefined, box.title), markdown(box.text));
          own.append(part);
        }
      } else
        own.append(
          el(
            "p",
            "ed-hint",
            "Nothing yet. Add a box, such as What you are seeing, How it is worked out or Built on.",
          ),
        );
    }
    start.hidden = boxes.length > 0 || layerOwn.length === 0;
    reset.hidden = boxes.length === 0 || layerOwn.length === 0;
    add.disabled = boxes.length >= MAX_BOXES;
    add.title = add.disabled ? `At most ${MAX_BOXES} boxes` : "";
    list.replaceChildren(
      ...boxes.map((box, index) => {
        const card = el("div", "ed-info-box");
        const head = el("div", "ed-info-head");
        const title = el("input", "ed-info-title");
        Object.assign(title, {
          type: "text",
          value: box.title,
          maxLength: MAX_TITLE,
          placeholder: "Heading, such as What you are seeing",
        });
        title.setAttribute("list", titles.id);
        title.ariaLabel = `Heading of box ${index + 1}`;
        title.addEventListener("input", () => (box.title = title.value));
        title.addEventListener("change", save);
        const small = (
          label: string,
          name: string,
          run: () => void,
          off = false,
        ) => {
          const node = el("button", "ed-slide-tool");
          node.type = "button";
          node.title = node.ariaLabel = label;
          node.disabled = off;
          node.append(icon(name, 14));
          node.addEventListener("click", run);
          return node;
        };
        const move = (by: number) => {
          boxes.splice(index + by, 0, ...boxes.splice(index, 1));
          save();
          draw();
        };
        head.append(
          title,
          small("Earlier", "up", () => move(-1), index === 0),
          small("Later", "down", () => move(1), index === boxes.length - 1),
          small("Remove this box", "trash", () => {
            boxes.splice(index, 1);
            save();
            draw();
          }),
        );
        const text = el("textarea", "ed-info-text");
        Object.assign(text, {
          rows: 4,
          maxLength: MAX_TEXT,
          value: box.text,
          placeholder: "A few lines. Markdown works.",
        });
        text.ariaLabel = `Text of box ${index + 1}`;
        // The box as visitors will see it, as it is typed.
        const preview = el("div", "ed-info-preview");
        const show = () => preview.replaceChildren(markdown(text.value));
        show();
        text.addEventListener("input", () => {
          box.text = text.value;
          show();
        });
        text.addEventListener("change", save);
        card.append(head, text, preview);
        return card;
      }),
    );
  };

  add.addEventListener("click", () => {
    boxes.push({ title: boxes.length === 0 ? INFO_TITLES[0] : "", text: "" });
    draw();
    list
      .querySelector<HTMLTextAreaElement>(
        ".ed-info-box:last-child .ed-info-text",
      )
      ?.focus();
  });
  start.addEventListener("click", () => {
    boxes = aboutBoxes(manifest);
    save();
    draw();
  });
  reset.addEventListener("click", () => {
    boxes = [];
    save();
    draw();
  });

  const previous = ed.sync.get(id);
  ed.sync.set(id, (state) => {
    previous?.(state);
    const theirs = state.button?.info ?? [];
    const key = JSON.stringify(theirs);
    // Typing is never overwritten, and an empty box being written stays until it is saved.
    if (key === sent || fold.contains(document.activeElement)) return;
    sent = key;
    boxes = theirs.map((box) => ({ ...box }));
    draw();
  });
  draw();
  return fold;
}
