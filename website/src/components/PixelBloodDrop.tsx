import type { SVGProps } from "react";

/**
 * Crisp 16x16 pixel-art red blood drop icon used as the blood-icons brand mark.
 */
export function PixelBloodDrop({ className, ...props }: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 16 16"
      shapeRendering="crispEdges"
      aria-hidden="true"
      className={className}
      {...props}
    >
      {/* Outer dark maroon pixel outline */}
      <rect x="7" y="1" width="2" height="2" fill="#540816" />
      <rect x="6" y="3" width="1" height="2" fill="#540816" />
      <rect x="9" y="3" width="1" height="2" fill="#540816" />
      <rect x="5" y="5" width="1" height="2" fill="#540816" />
      <rect x="10" y="5" width="1" height="2" fill="#540816" />
      <rect x="4" y="7" width="1" height="2" fill="#540816" />
      <rect x="11" y="7" width="1" height="2" fill="#540816" />
      <rect x="3" y="9" width="1" height="4" fill="#540816" />
      <rect x="12" y="9" width="1" height="4" fill="#540816" />
      <rect x="4" y="13" width="2" height="1" fill="#540816" />
      <rect x="10" y="13" width="2" height="1" fill="#540816" />
      <rect x="6" y="14" width="4" height="1" fill="#540816" />

      {/* Multi-shade crimson fill with upper-left highlight & deep shadow crescent */}
      <rect x="7" y="3" width="1" height="1" fill="#F43F5E" />
      <rect x="8" y="3" width="1" height="1" fill="#BE123C" />
      <rect x="7" y="4" width="1" height="1" fill="#F43F5E" />
      <rect x="8" y="4" width="1" height="1" fill="#DC2626" />
      <rect x="6" y="5" width="1" height="1" fill="#F43F5E" />
      <rect x="7" y="5" width="1" height="1" fill="#EF4444" />
      <rect x="8" y="5" width="2" height="1" fill="#BE123C" />
      <rect x="6" y="6" width="1" height="1" fill="#F43F5E" />
      <rect x="7" y="6" width="2" height="1" fill="#DC2626" />
      <rect x="9" y="6" width="1" height="1" fill="#BE123C" />
      <rect x="5" y="7" width="1" height="1" fill="#F43F5E" />
      <rect x="6" y="7" width="1" height="1" fill="#FFE4E6" />
      <rect x="7" y="7" width="2" height="1" fill="#DC2626" />
      <rect x="9" y="7" width="1" height="1" fill="#BE123C" />
      <rect x="10" y="7" width="1" height="1" fill="#991B1B" />
      <rect x="5" y="8" width="1" height="1" fill="#FFFFFF" />
      <rect x="6" y="8" width="1" height="1" fill="#F43F5E" />
      <rect x="7" y="8" width="2" height="1" fill="#DC2626" />
      <rect x="9" y="8" width="1" height="1" fill="#BE123C" />
      <rect x="10" y="8" width="1" height="1" fill="#991B1B" />
      <rect x="4" y="9" width="1" height="1" fill="#F43F5E" />
      <rect x="5" y="9" width="1" height="1" fill="#FFFFFF" />
      <rect x="6" y="9" width="2" height="1" fill="#DC2626" />
      <rect x="8" y="9" width="2" height="1" fill="#BE123C" />
      <rect x="10" y="9" width="2" height="1" fill="#991B1B" />
      <rect x="4" y="10" width="2" height="1" fill="#EF4444" />
      <rect x="6" y="10" width="1" height="1" fill="#DC2626" />
      <rect x="7" y="10" width="3" height="1" fill="#BE123C" />
      <rect x="10" y="10" width="1" height="1" fill="#991B1B" />
      <rect x="11" y="10" width="1" height="1" fill="#7F1D1D" />
      <rect x="4" y="11" width="2" height="1" fill="#DC2626" />
      <rect x="6" y="11" width="3" height="1" fill="#BE123C" />
      <rect x="9" y="11" width="2" height="1" fill="#991B1B" />
      <rect x="11" y="11" width="1" height="1" fill="#7F1D1D" />
      <rect x="4" y="12" width="3" height="1" fill="#BE123C" />
      <rect x="7" y="12" width="3" height="1" fill="#991B1B" />
      <rect x="10" y="12" width="2" height="1" fill="#7F1D1D" />
      <rect x="6" y="13" width="2" height="1" fill="#991B1B" />
      <rect x="8" y="13" width="2" height="1" fill="#7F1D1D" />
    </svg>
  );
}
