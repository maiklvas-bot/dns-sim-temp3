import "../../styles/store-hall.css";
import { DESK_ASSETS, HALL_ASSETS } from "./assets";
import { StoreHall as Hall, type StoreHallOptions as Options } from "./hall";

export type StoreHallOptions = Omit<Options, "assets">;
/** Зал с материалами приложения. */
export class StoreHall extends Hall {
  constructor(container: HTMLElement, options: StoreHallOptions) {
    super(container, { ...options, assets: HALL_ASSETS });
  }
}
export { hasWebGL2, type HallEvents, type HallTheme, type HallUpdate, type HotState, type PersonalSummary } from "./hall";
export { crowdTarget, daypartOf } from "./sim/hall-sim";
export type { PersonalEntry } from "./sim/personal";
export type { VisitorInput } from "./sim/visitors";
export { DESK_ASSETS, HALL_ASSETS };
