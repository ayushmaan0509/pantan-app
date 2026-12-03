import type { ComponentType } from "react";

import type { RouteName } from "@/app/navigation/routes";

import { screens as auth } from "./auth";
import { screens as signup } from "./signup";
import { screens as home } from "./home";
import { screens as redeem } from "./redeem";
import { screens as receiver } from "./receiver";
import { screens as content } from "./content";
import { screens as profile } from "./profile";
import { screens as demo } from "./demo";
import { screens as approval } from "./approval";

/** Route name → screen component, merged from each area. */
export const SCREENS = {
  ...auth,
  ...signup,
  ...home,
  ...redeem,
  ...receiver,
  ...content,
  ...profile,
  ...demo,
  ...approval,
}satisfies Partial<Record<RouteName, ComponentType<any>>>;
