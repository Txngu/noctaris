import { Hero } from "../components/home/Hero";
import { TrustRow } from "../components/home/TrustRow";
import { CategoryTiles } from "../components/home/CategoryTiles";
import { ReleasesBanner } from "../components/home/ReleasesBanner";
import { Bestsellers } from "../components/home/Bestsellers";
import { PromoBanners } from "../components/home/PromoBanners";
import { GameStrip } from "../components/home/GameStrip";

export function Home() {
  return (
    <>
      <Hero />
      <TrustRow />
      <div className="space-y-6 md:space-y-8">
        <CategoryTiles />
        <ReleasesBanner />
        <div className="pt-4">
          <Bestsellers />
        </div>
        <PromoBanners />
        <GameStrip />
      </div>
    </>
  );
}
