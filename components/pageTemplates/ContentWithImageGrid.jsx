import React from 'react';
import ImageGrid from '../imageGrid/ImageGrid';
import { RelatedTreatments, TreatmentBody, TreatmentCta, TreatmentFaq, TreatmentHero, TreatmentTrustStrip, useTreatmentText } from '../treatment/TreatmentParts';

/** Treatment page: the first image leads the hero, the rest form the gallery. */
export default function ContentWithImageGrid(props) {
  const { images = [], title = '', sections = [], tables = [], faq = [], heroImage, intro } = props;
  const { t } = useTreatmentText();

  // Hero: first uploaded image, then heroImage, then the clinic cover.
  const featuredImage = (images && images.length > 0 && images[0]?.src) || heroImage || '/assets/images/carousel/office-main.webp';
  const featuredAlt = (images && images.length > 0 && images[0]?.alt) || title || 'دکتر بابک ختایی';
  // If the first image was used as hero, remaining images go to the gallery.
  const galleryImages = images && images.length > 1 ? images.slice(1) : (images.length === 1 ? images : []);

  return (
    <div className="bg-slate-50/50 min-h-screen">
      <TreatmentHero title={title} intro={intro} image={featuredImage} imageAlt={featuredAlt} />
      <TreatmentTrustStrip />
      <TreatmentBody sections={sections} tables={tables} faq={faq} />
      <TreatmentFaq faq={faq} />
      {galleryImages.length > 0 ? (
        <ImageGrid images={galleryImages} title={t.gallery} />
      ) : null}
      <RelatedTreatments />
      <TreatmentCta />
    </div>
  );
}
