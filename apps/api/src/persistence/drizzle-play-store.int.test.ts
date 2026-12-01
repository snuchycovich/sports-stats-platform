import { createDrizzlePlayStore } from "./drizzle-play-store";
import { describePlayStoreContract } from "./play-store.contract";

describePlayStoreContract("Drizzle", createDrizzlePlayStore);
