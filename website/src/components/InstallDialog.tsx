import { CopyButton } from "@/components/CopyButton";
import { PixelBloodDrop } from "@/components/PixelBloodDrop";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CatalogPack } from "@/lib/icon-store";

interface InstallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activePack?: CatalogPack | null;
}

export function InstallDialog({ open, onOpenChange, activePack }: InstallDialogProps) {
  const packId = activePack?.id ?? "lu";
  const packNs = activePack?.namespace ?? "blood_icons.lu";
  const packPath = activePack?.path ?? "pkg/lu";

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

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f0c7d0] bg-[#fce8ec]">
              <PixelBloodDrop className="h-6 w-6" />
            </div>
            <div>
              <DialogTitle>Install blood-icons</DialogTitle>
              <DialogDescription>
                Add only the icon pack sub-package(s) you use — unused icons are tree-shaken out.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#231216]">
                1. Add to <code className="rounded bg-[#fce8ec] px-1 text-[#9f1239]">package.blood</code>
              </span>
              <CopyButton text={packageBlood} size="xs" variant="subtle" label="Copy" />
            </div>
            <pre className="overflow-x-auto rounded-xl border border-[#ead6da] bg-[#fdf6f7] p-3 text-[11px] leading-relaxed text-[#3b1520]">
              <code>{packageBlood}</code>
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#231216]">2. Or install via CLI</span>
              <CopyButton text={cliCmd} size="xs" variant="subtle" label="Copy" />
            </div>
            <pre className="overflow-x-auto rounded-xl border border-[#ead6da] bg-[#fdf6f7] p-3 text-[11px] text-[#3b1520]">
              <code>{cliCmd}</code>
            </pre>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#231216]">3. Render in Blood</span>
              <CopyButton text={usageSnippet} size="xs" variant="subtle" label="Copy" />
            </div>
            <pre className="overflow-x-auto rounded-xl border border-[#ead6da] bg-[#fdf6f7] p-3 text-[11px] leading-relaxed text-[#3b1520]">
              <code>{usageSnippet}</code>
            </pre>
          </div>

          <p className="text-[11px] text-[#8a656e]">
            Showing <code className="font-mono text-[#9f1239]">{packId}</code> ({packNs}) as the
            example pack. Switch packs in the sidebar to copy another sub-package path.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
