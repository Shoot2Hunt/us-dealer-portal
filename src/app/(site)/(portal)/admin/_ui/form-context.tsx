"use client";

import { createContext, useContext } from "react";
import type { LinkPage } from "@/lib/admin-data/content-defs";

/** What fields deep inside a form need from it: pages to link to, and a way to hold Save back during an upload. */
type FormContext = { pages: LinkPage[]; uploading: (by: 1 | -1) => void };
const Context = createContext<FormContext>({ pages: [], uploading: () => {} });
export const FormProvider = Context.Provider;
export const useFormContext = () => useContext(Context);
