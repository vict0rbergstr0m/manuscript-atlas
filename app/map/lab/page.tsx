import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MapLab } from "./map-lab";

export const metadata: Metadata = { title: "Map lab" };

/** A page for judging how the map looks: swatches, every glyph, and three fixed scenes. Not linked anywhere, and gone from a production build. */
export default function MapLabPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <MapLab />;
}
