import type { ReactNode } from "react";
import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
} from "@tanstack/react-router";
import { IconStudio } from "@/components/IconStudio";
import { withBase } from "@/lib/svg";
import { parseStudioSearch } from "@/lib/url-state";
import appCss from "@/styles/app.css?url";

export const Route = createRootRoute({
  validateSearch: parseStudioSearch,
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "blood-icons — Draw-to-Search Icon Explorer for Blood" },
      {
        name: "description",
        content:
          "Explore 56,621 icons across 31 open-source icon packs for Blood. Pure-math client-side draw-to-search with zero AI and zero backend.",
      },
      { name: "theme-color", content: "#be123c" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      {
        rel: "icon",
        type: "image/svg+xml",
        href: withBase("favicon.svg"),
      },
      {
        rel: "icon",
        type: "image/png",
        sizes: "64x64",
        href: withBase("favicon-64.png"),
      },
      {
        rel: "apple-touch-icon",
        sizes: "180x180",
        href: withBase("apple-touch-icon.png"),
      },
    ],
  }),
  component: RootComponent,
});

function RootComponent() {
  return (
    <RootDocument>
      <IconStudio />
      <Outlet />
    </RootDocument>
  );
}

function RootDocument({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}
