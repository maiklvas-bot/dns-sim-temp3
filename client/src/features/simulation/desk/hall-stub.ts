/** Заглушка монитора «Магазин», пока нет зала: фон, подпись, ждущие люди и метки. */
import hallDark from "@/assets/live-store/hall.jpg";
import hallLight from "@/assets/live-store/hall-l.jpg";
import type { HallFactory, HallVisitor } from "./hall-port";

export const createStubHall: HallFactory = (container, events) => {
  const root = document.createElement("div");
  root.className = "sd-hall";
  const make = (tag: string, className: string, text = "") => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const image = make("img", "sd-hall-bg") as HTMLImageElement;
  image.alt = "";
  const head = make("div", "sd-hall-head sd-glass");
  const clock = make("b", "sd-clock");
  head.append(clock, make("span", "", "Магазин"));
  const cards = make("div", "sd-hall-cards");
  root.append(image, head, cards);
  container.append(root);

  const waiting = new Map<string, HallVisitor>();
  const render = () => {
    cards.replaceChildren(...Array.from(waiting.values(), (visitor) => {
      const card = make("div", "sd-hall-card sd-glass");
      const button = make("button", "sd-btn sd-primary", "Выслушать") as HTMLButtonElement;
      button.type = "button";
      button.dataset.testid = "hall-listen";
      button.onclick = () => events.openVisitor(visitor.id);
      card.append(make("small", "", visitor.role), make("b", "", `${visitor.name} ждёт`), button);
      return card;
    }));
    events.hot(Array.from(waiting.values(), (visitor) => ({ id: visitor.id, label: `${visitor.name} ждёт ответа`, waiting: true })));
  };
  events.progress(1);

  return {
    update(input) {
      const src = input.theme === "light" ? hallLight : hallDark;
      if (image.getAttribute("src") !== src) image.src = src;
      if (clock.textContent !== input.clock) clock.textContent = input.clock;
    },
    surge() {},
    sendToCash() {},
    visitor(visitor) {
      if (waiting.has(visitor.id)) return;
      waiting.set(visitor.id, visitor);
      render();
    },
    visitorDone(id) {
      if (waiting.delete(id)) render();
    },
    dispose() {
      root.remove();
    },
  };
};
