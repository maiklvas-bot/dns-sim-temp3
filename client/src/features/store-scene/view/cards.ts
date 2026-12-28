/** Карточки внизу зала: личное обращение и пришедший из движка. */
import type { PersonalCard } from "../sim/personal";
import type { Visitor } from "../sim/visitors";
import { h, icon, named, nameClass, type Child } from "./dom";

const picture = (name: string, url: string | undefined) =>
  url ? h("img", { class: `port ${nameClass(name)}`, src: url, alt: "" })
    : h("span", { class: `ini nm ${nameClass(name)}`, "aria-hidden": "true" }, name[0] ?? "");

export function personalCard(card: PersonalCard, url: string | undefined, disabled: boolean): Child {
  return h("div", { class: "lg who", role: "alertdialog", "aria-label": card.who },
    picture(card.who, url),
    h("div", { class: "wt" },
      h("p", {}, h("b", {}, named(card.who)), `, ${card.role} `,
        h("button", { type: "button", class: "g say", "data-act": "voice" }, icon("volume"), "Повторить")),
      h("h2", { class: "q" }, card.said),
      h("div", { class: "qa" }, ...card.options.map(([label], n) =>
        h("button", { type: "button", class: "op", "data-act": `answer:${n}`, disabled }, h("s", {}, String(n + 1)), h("span", {}, named(label))))),
      h("div", { class: "ln" }, h("i")),
      h("small", { class: "free" }, "На оценку не влияет")));
}

export function visitorCard(v: Visitor, url: string | undefined, disabled: boolean): Child {
  return h("div", { class: "lg who", role: "dialog", "aria-label": v.name },
    picture(v.name, url),
    h("div", { class: "wt" },
      h("p", {}, h("b", {}, v.name), `, ${v.role}`),
      h("h2", { class: "q" }, v.text),
      h("div", { class: "row" }, h("button", { type: "button", class: "b", "data-act": `listen`, disabled }, "Выслушать"))));
}
