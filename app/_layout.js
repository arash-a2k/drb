import React from 'react';

import '../global.css';

import { LanguageProvider } from '../hooks'
import Header from '../components/header/Header';
import Footer from '../components/footer/Footer'
import { Link, Slot, Tabs } from 'expo-router';

export default function Layout() {
  return <LanguageProvider>
      <Header />
      <Slot />
      <Footer />
    </LanguageProvider>
}

