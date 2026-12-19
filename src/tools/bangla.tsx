import React from 'react';
import { HeroResizer } from './resize';

const BN_ROWS: [string, string, string, string][] = [
  ['ছবি রিসাইজ — চাকরির আবেদন', '300×300 px, 100KB-এর নিচে। Teletalk, BPSC, NTRCA form-এর ঠিক মাপ।', '/bn/job-photo-resizer', '300×300'],
  ['স্বাক্ষর রিসাইজ', '300×80 px, 60KB-এর নিচে। কাগজের পেছনটা সাদা করে দেওয়া হয়।', '/bn/signature-resizer', '300×80'],
  ['ছবি কমপ্রেস 100KB', 'যেকোনো ছবি 100KB-এর নিচে নামান, quality যতটা রাখা যায় রেখে।', '/bn/compress-image-to-100kb', 'exact KB'],
  ['ছবি আর স্বাক্ষর একসাথে', 'দুটোই এক page-এ তৈরি করে এক ZIP-এ download করুন।', '/job-photo-and-signature', 'ZIP'],
  ['Passport size ছবি', '45×55 mm ঠিক মাপে, print করার sheet-সহ।', '/passport-size-photo-maker', '45×55 mm'],
  ['PDF কমপ্রেস', 'বড় PDF ছোট করুন — scan করা document-এর জন্য সবচেয়ে কাজের।', '/compress-pdf', 'smaller'],
  ['PDF merge', 'অনেকগুলো PDF এক ফাইলে জোড়া দিন।', '/merge-pdf', 'pages'],
  ['ছবি থেকে লেখা (OCR)', 'Screenshot বা ছবি থেকে বাংলা/English লেখা বের করুন।', '/image-to-text', 'EN + বাংলা'],
  ['QR code তৈরি', 'Link বা নম্বর দিয়ে QR code বানিয়ে PNG download করুন।', '/qr-code-generator', 'PNG'],
];

/** Bangla home: same resizer, Bangla copy, links into BN + EN tools. */
export function BnHome() {
  return (<>
    <h1>Form যে মাপ চায়, ছবি ঠিক সেই মাপে করুন</h1>
    <p className="lede">চাকরির আবেদনে 300×300 ছবি 100KB-এর নিচে লাগবে? স্বাক্ষর 300×80?
      Preset বেছে ছবি দিন, download করুন। ছবি আপনার ফোনেই থাকে — কোথাও upload হয় না, sign-up-ও লাগে না।</p>
    <HeroResizer bn />
    <section className="tools">
      <div className="tools-head"><h2>সব tool</h2><span>সব free · Upload হয় না</span></div>
      <div className="catblock">
        <div className="tiles">
          {BN_ROWS.map(([name, desc, href, tag], i) => (
            <a className={'ttile' + (i < 2 ? ' lead' : '')} key={href + name} href={href}>
              <span className="ttile-top">
                <span className="name">{name}</span>
                {i === 0 ? <span className="ttile-most">সবচেয়ে বেশি ব্যবহৃত</span>
                  : tag && <span className="tag">{tag}</span>}
              </span>
              <p>{desc}</p>
            </a>
          ))}
        </div>
      </div>
    </section>
    <section className="privacyband">
      <h2>ছবি আপনার ফোনেই থাকে</h2>
      <p>বেশিরভাগ photo site-এ ছবি তাদের server-এ upload করতে হয়, তারপর line-এ দাঁড়িয়ে থাকতে হয়,
        শেষে daily limit। এখানে সব কাজ আপনার নিজের browser-এই হয় — অপেক্ষা নেই, আর আপনার ছবি ফোনের বাইরে যায়ই না।</p>
      <p>প্রতিটা tool হিসাব করে ঠিক মাপ দেয়: 300×300 চাইলে 300×300-ই পাবেন, 100KB-এর নিচে চাইলে
        তার নিচেই থাকবে — প্রতিবার। English version: <a href="/">PhotoResizeX in English</a></p>
    </section>
  </>);
}
