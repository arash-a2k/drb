import React from 'react';
import { useLanguage } from '../../../../hooks'

import SoloImageContentImageLines from '../../../../components/pageTemplates/SoloImageContentImageLines'
import Seo from '../../../../components/seo/Seo'


import * as text from '../dental-implants/dental-laminates.json'

export default function DentalLaminates() {
    const { lang } = useLanguage() || 'fa'

    const content = text[lang] || text.en
    const { images, title, sections, heroImage, imageTitle, tables } = content
    const dir = lang === 'fa' ? 'rtl' : 'ltr'

    return <div dir={dir}>
        <Seo
            lang={lang}
            path="/treatments/dental-laminates"
            title={content.seoTitle}
            description={content.seoDescription}
            // Russian has no content of its own yet and falls back to English.
            languages={['fa', 'en']}
        />
        <SoloImageContentImageLines
            images={images}
            title={title}

            sections={sections}
            imageTitle={imageTitle}
            heroImage={heroImage}
            tables={tables}
        />
    </div>
}
