import { useState } from "react";
import { Download, ExternalLink, Sparkles, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CopyButton } from "@/components/CopyButton";
import type { CatalogPack, LoadedIconDetail } from "@/lib/icon-store";
import {
  buildIconSvg,
  colorToBloodHexLiteral,
  getRenderMode,
} from "@/lib/svg";
import { cn } from "@/lib/utils";

interface IconInspectorProps {
  globalIndex: number;
  pack: CatalogPack;
  name: string;
  flags: number;
  detail: LoadedIconDetail | null;
  previewColor: string;
  score?: number;
  workerReady: boolean;
  onFindSimilar: (globalIndex: number) => void;
  onClose?: () => void;
}

type StageTheme = "light" | "dark" | "checker";

const MODE_META = {
  stroke: { label: "Stroke", dot: "bg-[#e11d48]", text: "text-[#be123c]" },
  fill: { label: "Fill", dot: "bg-[#9f1239]", text: "text-[#881337]" },
  color: { label: "Multi-color", dot: "bg-[#ea580c]", text: "text-[#c2410c]" },
} as const;

export function IconInspector({
  globalIndex,
  pack,
  name,
  flags,
  detail,
  previewColor,
  score,
  workerReady,
  onFindSimilar,
  onClose,
}: IconInspectorProps) {
  const [stage, setStage] = useState<StageTheme>("light");
  const mode = getRenderMode(flags);
  const modeMeta = MODE_META[mode];

  const isStroke = mode === "stroke";
  const multiColor = mode === "color";
  const bloodCall = `${pack.namespace}.${name}()`;
  const effectivePreviewColor =
    stage === "dark" && previewColor.toLowerCase() === "#231216"
      ? "#fff1f3"
      : previewColor;

  const previewSvg = detail
    ? buildIconSvg(
        {
          viewBox: detail.viewBox,
          body: detail.body,
          isStroke,
          strokeWidth: detail.strokeWidth,
          multiColor,
        },
        96,
        effectivePreviewColor,
      )
    : null;

  const exportSvg = detail
    ? buildIconSvg(
        {
          viewBox: detail.viewBox,
          body: detail.body,
          isStroke,
          strokeWidth: detail.strokeWidth,
          multiColor,
        },
        24,
        multiColor ? "currentColor" : previewColor,
      )
    : "";

  const bloodHex = colorToBloodHexLiteral(previewColor);
  const depSnippet = `Dep { name: "${pack.namespace}", source: .Git { url: "https://github.com/Aexylus/blood-icons.git", tag: "v0.1.0", path: "${pack.path}" } }`;
  const cliSnippet = `blood pkg add github:Aexylus/blood-icons@v0.1.0 --path=${pack.path}`;
  const uiDrawSnippet = `blood_icons.ui.draw(mut v, "icon_${name}", ${bloodCall}, 24.0, ui.Color.from_rgb(${bloodHex}, 1.0))`;
  const toSvgSnippet = `blood_icons.to_svg(${bloodCall}, 24u32, "${previewColor}")`;
  const rgbaSnippet = `blood_icons.ui.render_rgba(${bloodCall}, 32u32, "currentColor")?`;

  const handleDownload = () => {
    if (!exportSvg) return;
    const blob = new Blob([exportSvg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pack.id}-${name}.svg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <Card className="flex h-full flex-col overflow-hidden">
      <Tabs defaultValue="details" className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-[#efe0e3] px-4 pt-3">
          <TabsList className="border-b-0">
            <TabsTrigger value="details">Details</TabsTrigger>
            <TabsTrigger value="blood">Blood</TabsTrigger>
            <TabsTrigger value="svg">SVG</TabsTrigger>
          </TabsList>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details panel"
              className="mb-2 rounded-lg p-1 text-[#7d5b63] hover:bg-[#fce8ec] hover:text-[#9f1239] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <ScrollArea className="flex-1">
          <div className="p-4 space-y-4">
            {/* Large preview stage */}
            <div className="space-y-2">
              <div
                className={cn(
                  "relative flex h-40 w-full items-center justify-center rounded-xl border border-[#ead6da] transition-colors",
                  stage === "light" && "bg-[#fdf7f8]",
                  stage === "dark" && "bg-[#1f0d12] border-[#3d1c25]",
                  stage === "checker" && "checker-stage",
                )}
              >
                {previewSvg ? (
                  <div
                    className="h-24 w-24 [&>svg]:h-full [&>svg]:w-full"
                    dangerouslySetInnerHTML={{ __html: previewSvg }}
                  />
                ) : (
                  <div className="h-20 w-20 rounded-xl skeleton-rose" />
                )}

                {typeof score === "number" && (
                  <Badge variant="soft" className="absolute left-2.5 top-2.5 font-mono text-[10px]">
                    {Math.round(score * 100)}% match
                  </Badge>
                )}

                <div className="absolute bottom-2 right-2 flex items-center gap-0.5 rounded-lg border border-[#ead6da]/80 bg-white/90 p-0.5 shadow-sm backdrop-blur">
                  {(["light", "dark", "checker"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setStage(s)}
                      className={cn(
                        "rounded-md px-1.5 py-0.5 text-[10px] font-medium capitalize transition-colors cursor-pointer",
                        stage === s
                          ? "bg-[#be123c] text-white"
                          : "text-[#7d5b63] hover:text-[#9f1239]",
                      )}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="truncate font-mono text-[13px] font-semibold text-[#231216]">
                    {name}()
                  </h3>
                  <p className="truncate font-mono text-[11px] text-[#8a656e]">
                    {pack.namespace}
                  </p>
                </div>
                <CopyButton
                  text={bloodCall}
                  size="xs"
                  variant="subtle"
                  label="Copy"
                  title="Copy full Blood icon call"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!workerReady}
                  onClick={() => onFindSimilar(globalIndex)}
                  className="col-span-2"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Find Similar Shapes
                </Button>
                <CopyButton
                  text={exportSvg}
                  size="sm"
                  variant="outline"
                  label="Copy SVG"
                  disabled={!detail}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleDownload}
                  disabled={!detail}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>.svg</span>
                </Button>
              </div>
            </div>

            <TabsContent value="details" className="m-0 space-y-4">
              <Separator />
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#231216]">
                  <span className={cn("h-2 w-2 rounded-full", modeMeta.dot)} />
                  Icon Metadata
                </div>
                <dl className="space-y-1.5 text-xs">
                  <MetaRow label="Pack" value={pack.name} />
                  <MetaRow label="Namespace" value={pack.namespace} mono />
                  <MetaRow label="Sub-package" value={pack.path} mono />
                  <MetaRow label="Function" value={`${name}()`} mono />
                  <MetaRow
                    label="Render Mode"
                    value={modeMeta.label}
                    valueClass={modeMeta.text}
                  />
                  <MetaRow
                    label="ViewBox"
                    value={detail ? detail.viewBox : "Loading..."}
                    mono
                  />
                  {isStroke && (
                    <MetaRow
                      label="Stroke Width"
                      value={detail ? `${detail.strokeWidth}` : "2"}
                      mono
                    />
                  )}
                  <MetaRow label="Version" value={pack.version} mono />
                  <div className="flex items-center justify-between gap-3 py-0.5">
                    <dt className="text-[#8a656e]">License</dt>
                    <dd className="text-right">
                      <a
                        href={pack.licenseUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#be123c] hover:underline"
                      >
                        {pack.license}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </dd>
                  </div>
                </dl>
              </div>

              <Separator />
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[#231216]">Quick Call</p>
                <CodeSnippetBox label="GPU Vector (0 tex slots)" code={uiDrawSnippet} />
              </div>

              <div className="flex flex-wrap gap-1.5 pt-1">
                <Badge variant="mono">{pack.id}</Badge>
                <Badge variant="secondary">{modeMeta.label}</Badge>
                <a href={pack.projectUrl} target="_blank" rel="noreferrer">
                  <Badge
                    variant="outline"
                    className="gap-1 hover:border-[#dfb5bf] hover:text-[#9f1239]"
                  >
                    Upstream <ExternalLink className="h-2.5 w-2.5" />
                  </Badge>
                </a>
              </div>
            </TabsContent>

            <TabsContent value="blood" className="m-0 space-y-3">
              <Separator />
              <CodeSnippetBox label="package.blood dependency" code={depSnippet} />
              <CodeSnippetBox label="CLI install" code={cliSnippet} />
              <CodeSnippetBox label="pkg/ui GPU vector (0 tex slots)" code={uiDrawSnippet} />
              <CodeSnippetBox label="Standalone SVG string" code={toSvgSnippet} />
              <CodeSnippetBox
                label={
                  multiColor
                    ? "Recommended: analytic RGBA (multi-color)"
                    : "Analytic RGBA fallback (pkg/svg)"
                }
                code={rgbaSnippet}
                highlight={multiColor}
              />
            </TabsContent>

            <TabsContent value="svg" className="m-0 space-y-3">
              <Separator />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#231216]">
                    SVG Output (24px)
                  </span>
                  <CopyButton text={exportSvg} size="xs" variant="subtle" label="Copy" />
                </div>
                <pre className="max-h-72 overflow-auto rounded-xl border border-[#ead6da] bg-[#fdf6f7] p-3 text-[11px] leading-relaxed text-[#4f212d] whitespace-pre-wrap break-all">
                  {detail ? exportSvg : "Loading SVG markup..."}
                </pre>
              </div>
            </TabsContent>
          </div>
        </ScrollArea>
      </Tabs>
    </Card>
  );
}

function MetaRow({
  label,
  value,
  mono,
  valueClass,
}: {
  label: string;
  value: string;
  mono?: boolean;
  valueClass?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-0.5">
      <dt className="shrink-0 text-[#8a656e]">{label}</dt>
      <dd
        className={cn(
          "truncate text-right font-medium text-[#231216]",
          mono && "font-mono text-[11px]",
          valueClass,
        )}
        title={value}
      >
        {value}
      </dd>
    </div>
  );
}

function CodeSnippetBox({
  label,
  code,
  highlight,
}: {
  label: string;
  code: string;
  highlight?: boolean;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span
          className={cn(
            "text-[11px] font-medium",
            highlight ? "text-[#c2410c]" : "text-[#7d5b63]",
          )}
        >
          {label}
        </span>
        <CopyButton text={code} size="xs" variant="ghost" className="h-6 px-1.5" />
      </div>
      <pre
        className={cn(
          "overflow-x-auto rounded-xl border p-2.5 text-[10.5px] leading-relaxed text-[#3b1520]",
          highlight
            ? "border-[#fed7aa] bg-[#fff7ed]"
            : "border-[#ead6da] bg-[#fdf6f7]",
        )}
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}
