"use client";

import { createContext } from "react";

// The catalogue loads inside the workspace. Only reserve room once it resolves a row.
export const CompareDockContext = createContext<((visible: boolean) => void) | null>(null);
