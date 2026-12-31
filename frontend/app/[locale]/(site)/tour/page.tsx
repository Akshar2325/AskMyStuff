import { getTranslations } from "next-intl/server";
import { Picture } from "@/components/marketing/picture";
import { type Picture as Shot, pictures } from "@/lib/pictures";
import { pictureData, publicPage } from "@/lib/seo";

export const generateMetadata = () => publicPage("/tour", "tour", { markdown: true });

/** Opens the picture alone, because a screen of a computer is hard to read on a phone. */
const Large = (props: { picture: Shot; first?: boolean }) => (
  <a href={props.picture.src} target="_blank" rel="noopener" className="block rounded-lg">
    <Picture {...props} />
  </a>
);

export default async function TourPage() {
  const t = await getTranslations();
  const { home, shots, phones, logos } = pictures(t);
  const rows = [
    { name: "phone", pictures: phones },
    { name: "logo", pictures: logos },
  ] as const;
  return (
    <article className="mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(pictureData(t)).replace(/</g, "\\u003c"),
        }}
      />
      <h1 className="max-w-3xl text-display-xl">{t("tour.title")}</h1>
      <p className="mt-6 max-w-2xl text-lg leading-relaxed">{t("tour.intro")}</p>
      <div className="mt-12">
        <Large picture={home} first />
      </div>
      <div className="mt-16 border-t border-hairline">
        {shots.map((shot) => (
          <section
            key={shot.src}
            className="grid gap-6 border-b border-hairline py-10 lg:grid-cols-[4fr_8fr] lg:gap-12 lg:py-14"
          >
            <div>
              <h2 className="text-title-lg">{shot.title}</h2>
              <p className="mt-3 leading-relaxed">{shot.text}</p>
            </div>
            <Large picture={shot} />
          </section>
        ))}
        {rows.map((row) => (
          <section key={row.name} className="border-b border-hairline py-10 lg:py-14">
            <h2 className="text-title-lg">{t(`tour.${row.name}.title`)}</h2>
            <p className="mt-3 max-w-2xl leading-relaxed">{t(`tour.${row.name}.text`)}</p>
            <ul className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-8">
              {row.pictures.map((picture) => (
                <li key={picture.src}>
                  <Large picture={picture} />
                  <p className="mt-3 text-sm text-quiet">{picture.title}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </article>
  );
}
