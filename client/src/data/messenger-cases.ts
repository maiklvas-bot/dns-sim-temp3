import type { ChatInfo, RuntimeMessengerCase as MessengerCase, RuntimeOption as MessengerOption } from "@shared/simulation-content";
import { createRuntimeArrayProxy, getSimulationContentSnapshot } from "@/lib/runtime-content";

export type { ChatInfo, MessengerCase, MessengerOption };

export const CHATS: ChatInfo[] = createRuntimeArrayProxy(() => getSimulationContentSnapshot().messengerChats);
export const MESSENGER_CASES: MessengerCase[] = createRuntimeArrayProxy(() => getSimulationContentSnapshot().messengerCases);

