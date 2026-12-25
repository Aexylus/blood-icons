import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/pack/$packId")({
  head: ({ params }) => ({
    meta: [
      {
        title: `${params.packId} — blood-icons Explorer`,
      },
    ],
  }),
  component: PackRoute,
});

function PackRoute() {
  return null;
}
