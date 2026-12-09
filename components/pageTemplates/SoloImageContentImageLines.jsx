import React from 'react';
import ImageGrid from '../imageGrid/ImageGrid';
import { RelatedTreatments, TreatmentBody, TreatmentCta, TreatmentFaq, TreatmentHero, TreatmentTrustStrip, useTreatmentText } from '../treatment/TreatmentParts';

/** Treatment page: hero photo (heroImage), trust strip, article sections, FAQ, gallery of the remaining images. */
export default function SoloImageContentImageLines(props) {
  const { images = [], title = '', sections = [], heroImage, heroAlt, imageTitle, tables = [], faq = [], intro } = props;
  const { t } = useTreatmentText();

  const featuredImage = heroImage || (images && images.length > 0 && images[0]?.src) || '/assets/images/carousel/office-main.webp';
  const featuredAlt = heroAlt || (images && images.length > 0 && images[0]?.alt) || title || 'دکتر بابک ختایی';
  const galleryImages = images && images.length > 1 ? images.slice(1) : (images.length === 1 ? images : []);

  return (
    <div className="bg-slate-50/50 min-h-screen">
      <TreatmentHero title={title} intro={intro} image={featuredImage} imageAlt={featuredAlt} />
      <TreatmentTrustStrip />
      <TreatmentBody sections={sections} tables={tables} faq={faq} />
      <TreatmentFaq faq={faq} />
      {galleryImages.length > 0 ? (
        <ImageGrid title={imageTitle || t.gallery} images={galleryImages} />
      ) : null}
      <RelatedTreatments />
      <TreatmentCta />
    </div>
  );
}
