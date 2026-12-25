import type { ReactNode } from "react";
import { ExternalLink, Sparkles } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { PixelBloodDrop } from "@/components/PixelBloodDrop";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CatalogPack } from "@/lib/icon-store";
import { withBase } from "@/lib/svg";

interface InstallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activePack?: CatalogPack | null;
}

export function InstallDialog({ open, onOpenChange, activePack }: InstallDialogProps) {
  const packId = activePack?.id ?? "lu";
  const packNs = activePack?.namespace ?? "blood_icons.lu";
  const packPath = activePack?.path ?? "pkg/lu";

  const llmsRelativeUrl = withBase("llms.txt");
  const llmsFullUrl =
    typeof window !== "undefined"
      ? new URL(llmsRelativeUrl, window.location.origin).href
      : `https://aexylus.github.io/blood-icons/llms.txt`;

  const packageBlood = `deps: [
    Dep { name: "blood_icons", source: .Git { url: "https://github.com/Aexylus/blood-icons.git", tag: "v0.1.0", path: "pkg/blood_icons" } }
    Dep { name: "blood_icons.ui", source: .Git { url: "https://github.com/Aexylus/blood-icons.git", tag: "v0.1.0", path: "pkg/blood_icons_ui" } }
    Dep { name: "${packNs}", source: .Git { url: "https://github.com/Aexylus/blood-icons.git", tag: "v0.1.0", path: "${packPath}" } }
]`;

  const cliCmd = `blood pkg add github:Aexylus/blood-icons@v0.1.0 --path=${packPath}`;

  const usageSnippet = `// Zero-texture-slot GPU vector drawing in pkg/ui
blood_icons.ui.draw(mut v, "icon_cam", blood_icons.lu.camera(), 18.0, ui.Color.from_rgb(0xBE123Cu32, 1.0))

// Standalone SVG string
let svg = blood_icons.to_svg(blood_icons.lu.folder_open(), 24u32, "#BE123C")`;

  const llmPrompt = `Install and use \`blood-icons\` (v0.1.0, for Blood 0.0.23+) with the \`${packId}\` pack (\`${packNs}\`):

1. Add these dependencies to \`package.blood\` (or run \`blood pkg add github:Aexylus/blood-icons@v0.1.0 --path=<path>\`):
${packageBlood}

2. Naming rules:
   - Icons are standalone functions: \`${packNs}.<snake_case_name>() -> blood_icons.Icon\` (100% tree-shakeable).
   - Leading digits are prefixed with \`icon_\` (e.g. \`icon_500px()\`).
   - Blood keyword collisions are suffixed with \`_icon\` (e.g. \`copy_icon()\`, \`move_icon()\`, \`type_icon()\`).
   - Multi-variant packs use prefixes/suffixes like \`outline_*\`, \`*_filled\`, \`reg_*\`, \`solid_*\`.

3. Rendering APIs:
   - GPU vector in \`pkg/ui\` (0 texture slots): \`blood_icons.ui.draw(mut v, "id", ${packNs}.camera(), 18.0, ui.Color.from_rgb(0xBE123Cu32, 1.0))\`
   - Standalone SVG string: \`blood_icons.to_svg(${packNs}.camera(), 24u32, "#BE123C")\`
   - Multicolor packs (\`fc\`, \`di\`): \`blood_icons.ui.render_rgba(blood_icons.fc.approval(), 32u32, "currentColor")?\`

Full machine-readable guide (all 31 packs): ${llmsFullUrl}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader className="shrink-0 pr-8">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#f0c7d0] bg-[#fce8ec]">
              <PixelBloodDrop className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <DialogTitle>Install blood-icons</DialogTitle>
              <DialogDescription className="mt-1">
                Add only the icon pack sub-package(s) you use — unused icons are tree-shaken out.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Tabs defaultValue="quickstart" className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <TabsList className="shrink-0 w-full justify-start">
            <TabsTrigger value="quickstart">Quickstart (Blood)</TabsTrigger>
            <TabsTrigger value="llms" className="gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[#be123c]" />
              For LLMs &amp; Agents
            </TabsTrigger>
          </TabsList>

          <div className="mt-3 min-h-0 flex-1 overflow-y-auto overflow-x-hidden pr-1">
            <TabsContent value="quickstart" className="m-0 min-w-0 space-y-4">
              <SnippetSection
                title={
                  <>
                    1. Add to{" "}
                    <code className="rounded bg-[#fce8ec] px-1 text-[#9f1239]">package.blood</code>
                  </>
                }
                copyText={packageBlood}
              />

              <SnippetSection title="2. Or install via CLI" copyText={cliCmd} />

              <SnippetSection title="3. Render in Blood" copyText={usageSnippet} />

              <p className="text-[11px] text-[#8a656e]">
                Showing <code className="font-mono text-[#9f1239]">{packId}</code> ({packNs}) as the
                example pack. Switch packs in the sidebar to copy another sub-package path.
              </p>
            </TabsContent>

            <TabsContent value="llms" className="m-0 min-w-0 space-y-4">
              <div className="min-w-0 space-y-2 rounded-xl border border-[#f0c7d0] bg-[#fdf5f7] p-3 text-xs text-[#5d2d39]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#231216]">
                      Machine-readable spec (<code className="font-mono text-[#be123c]">llms.txt</code>)
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#7d5b63]">
                      Standard format used by Claude Code, Codex, Cursor, and other coding agents.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <CopyButton text={llmsFullUrl} size="xs" variant="outline" label="Copy URL" />
                    <a
                      href={llmsRelativeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#e6ced3] bg-white px-2 text-[11px] font-medium text-[#3a1d24] hover:bg-[#fdf2f4] hover:text-[#9f1239]"
                    >
                      Open
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
                <code className="block w-full truncate rounded-lg border border-[#ead6da] bg-white px-2.5 py-1.5 text-[11px] text-[#881337]">
                  {llmsFullUrl}
                </code>
              </div>

              <SnippetSection
                title={
                  <>
                    Copy prompt or add to{" "}
                    <code className="rounded bg-[#fce8ec] px-1 text-[#9f1239]">AGENTS.md</code> /{" "}
                    <code className="rounded bg-[#fce8ec] px-1 text-[#9f1239]">CLAUDE.md</code>
                  </>
                }
                copyText={llmPrompt}
                copyLabel="Copy Prompt"
              />
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}

function SnippetSection({
  title,
  copyText,
  copyLabel = "Copy",
}: {
  title: ReactNode;
  copyText: string;
  copyLabel?: string;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span className="min-w-0 text-xs font-semibold text-[#231216]">{title}</span>
        <CopyButton
          text={copyText}
          size="xs"
          variant="subtle"
          label={copyLabel}
          className="shrink-0"
        />
      </div>
      <pre className="w-full max-w-full overflow-x-auto rounded-xl border border-[#ead6da] bg-[#fdf6f7] p-3 text-[11px] leading-relaxed text-[#3b1520] whitespace-pre-wrap break-words">
        <code>{copyText}</code>
      </pre>
    </div>
  );
}
