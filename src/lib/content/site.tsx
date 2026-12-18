import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ImgHTMLAttributes,
  type ReactNode,
} from "react";
import type { PublicEntry, Snapshot } from "../../../shared/content";

const Context = createContext<{ snapshot: Snapshot | null; preview: boolean }>({
  snapshot: null,
  preview: false,
});
export const localSite = import.meta.env.VITE_SOLARWIN_LOCAL === "1";
const loopbackUi = localSite || import.meta.env.VITE_SOLARWIN_STAGING === "1";
const apiOrigin = loopbackUi
  ? ""
  : import.meta.env.VITE_API_ORIGIN || "https://api.solarwin.com.vn";
const mediaOrigin = loopbackUi
  ? ""
  : import.meta.env.VITE_MEDIA_ORIGIN || "https://media.solarwin.com.vn";
export const quoteEndpoint = `${apiOrigin}/v1/quote-requests`;
const missingImage = "/image-unavailable.svg";

export function SiteContentProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<{ snapshot: Snapshot | null; preview: boolean }>({
    snapshot: null,
    preview: false,
  });
  useEffect(() => {
    const preview =
      loopbackUi && new URLSearchParams(window.location.search).get("preview") === "draft";
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 3500);
    const url = preview ? "/__solarwin-preview" : `${apiOrigin}/v1/site`;
    fetch(url, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Snapshot unavailable");
        const snapshot: Snapshot = await response.json();
        if (snapshot.entries && Number.isFinite(snapshot.releaseId)) setData({ snapshot, preview });
      })
      .catch(() => undefined)
      .finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, []);

  return <Context.Provider value={data}>{children}</Context.Provider>;
}

export function useSiteContent(section: string) {
  const { snapshot, preview } = useContext(Context);
  const entries = snapshot?.entries;
  const copy = entries?.[`${section}.copy`]?.[0]?.fields;
  function source(media: string, size = "card") {
    return preview
      ? `/__solarwin-preview-image/${media}/${size}`
      : `${mediaOrigin}/images/${media}/${size}`;
  }
  return {
    snapshot,
    text(key: string, fallback: string) {
      const text = copy?.[key];
      return typeof text === "string" ? text : fallback;
    },
    contact(key: string, fallback: string, prefix = "") {
      const value = entries?.["Settings.business"]?.[0]?.fields[key];
      return prefix + (typeof value === "string" ? value : fallback);
    },
    list<T extends object>(
      group: string,
      defaults: readonly T[],
    ): (T & { $fallback?: string; $alt?: string })[] {
      if (!entries) return [...defaults];
      return (entries[`${section}.${group}`] ?? []).map((entry: PublicEntry) => {
        const original = defaults[entry.base ?? 0] ?? defaults[0];
        const fallback = original as { src?: string; img?: string } | undefined;
        const result = { ...original, ...entry.fields, $alt: entry.alt };
        if (fallback?.src)
          return {
            ...result,
            src: entry.media ? source(entry.media) : missingImage,
            $fallback: fallback.src,
          };
        if (fallback?.img)
          return {
            ...result,
            img: entry.media ? source(entry.media) : missingImage,
            $fallback: fallback.img,
          };
        return result;
      });
    },
    strings(group: string, defaults: string[]) {
      if (!entries) return defaults;
      return (entries[`${section}.${group}`] ?? []).flatMap(({ fields }) =>
        typeof fields.value === "string" ? [fields.value] : [],
      );
    },
    image(id: string, fallbackSrc: string, alt: string) {
      const entry = entries?.[`${section}.featured`]?.find((row) => row.id === id);
      return {
        src: entry ? (entry.media ? source(entry.media, "full") : missingImage) : fallbackSrc,
        fallbackSrc,
        alt: entry?.alt || alt,
      };
    },
  };
}

export function useSiteSeo(section: string) {
  const { snapshot } = useContext(Context);
  const info = snapshot?.entries[`${section}.seo`]?.[0]?.fields;
  const business = snapshot?.entries["Settings.business"]?.[0]?.fields;
  useEffect(() => {
    if (!info) return;
    const original = document.title;
    if (typeof info.title === "string") document.title = info.title;
    const tags = Object.entries(info).flatMap(([key, value]) => {
      if (key === "title" || typeof value !== "string") return [];
      const selector = key.startsWith("og_")
        ? `meta[property="${key.replace("_", ":")}"]`
        : `meta[name="${key}"]`;
      const tag = document.head.querySelector<HTMLMetaElement>(selector);
      if (!tag) return [];
      const previous = tag.content;
      tag.content = value;
      return [{ tag, previous }];
    });
    const structuredData =
      section === "Home" && business
        ? document.head.querySelector<HTMLScriptElement>('script[type="application/ld+json"]')
        : null;
    const originalData = structuredData?.textContent;
    if (structuredData && originalData && business) {
      const data = JSON.parse(originalData);
      if (data["@type"] === "LocalBusiness") {
        const phone = business.phonePrimary;
        if (typeof phone === "string")
          data.telephone = phone.startsWith("0") ? "+84" + phone.slice(1) : phone;
        data.email = business.email;
        data.address.streetAddress = business.streetAddress;
        structuredData.textContent = JSON.stringify(data);
      }
    }
    return () => {
      document.title = original;
      tags.forEach(({ tag, previous }) => {
        tag.content = previous;
      });
      if (structuredData && originalData) structuredData.textContent = originalData;
    };
  }, [business, info, section]);
}

export function ManagedImage({
  fallbackSrc,
  src,
  ...props
}: ImgHTMLAttributes<HTMLImageElement> & { fallbackSrc?: string }) {
  const isManaged = typeof src === "string" && /\/(images|__solarwin-preview-image)\//.test(src);
  return (
    <img
      {...props}
      src={src}
      srcSet={
        isManaged && src.endsWith("/card")
          ? `${src.replace(/\/card$/, "/thumb")} 480w, ${src} 960w`
          : undefined
      }
      sizes={
        isManaged && src.endsWith("/card")
          ? "(max-width: 640px) 92vw, (max-width: 1024px) 48vw, 360px"
          : undefined
      }
      onError={(event) => {
        const image = event.currentTarget;
        if (!fallbackSrc || image.getAttribute("src") === fallbackSrc) return;
        image.removeAttribute("srcset");
        image.src = fallbackSrc;
      }}
    />
  );
}
