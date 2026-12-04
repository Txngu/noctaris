import { useI18n } from "../../lib/i18n";
import { useStore } from "../../lib/store";
import { useQuery } from "../../data/useQuery";
import { fetchProductsByIds } from "../../data/shop";
import { ProductTile, ProductTileSkeleton } from "../../components/product/ProductTile";
import { StateNotice } from "../../components/ui/StateNotice";
import { ButtonLink } from "../../components/ui/Button";
import { PageHero } from "../../components/layout/PageHero";

export function Wishlist() {
  const { t } = useI18n();
  const { wishlist } = useStore();
  const q = useQuery(`wish-${wishlist.join(",")}`, (db) => fetchProductsByIds(db, wishlist), { cache: false });
  return (
    <>
      <PageHero compact crumbs={[{ label: t("wish.title") }]} titleA="" titleB={t("wish.title")} />
      <div className="container-x py-8">
        {wishlist.length === 0 ? (
          <StateNotice kind="empty" title={t("wish.empty")} text={t("wish.emptyText")} action={<ButtonLink to="/spiele">{t("cart.continue")}</ButtonLink>} />
        ) : q.status === "loading" ? (
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">{wishlist.map((id) => <li key={id}><ProductTileSkeleton /></li>)}</ul>
        ) : q.status === "ok" ? (
          <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-5">
            {q.data.map((p) => <li key={p.id} className="flex"><ProductTile product={p} className="w-full" /></li>)}
          </ul>
        ) : (
          <StateNotice kind={q.status === "offline" ? "offline" : "error"} title={q.status === "offline" ? t("state.notConnectedTitle") : t("state.error")} />
        )}
      </div>
    </>
  );
}
