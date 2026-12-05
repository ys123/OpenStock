import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addDays, insiderFilings, lockupFromProspectus, nasdaq100Changes, parseUsDate, sentences } from '@/lib/events/parse';

const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures/events', name), 'utf8');
const ARM_URL = 'https://www.sec.gov/Archives/edgar/data/1973239/000119312523235320/d550931d424b4.htm';
const NDX_URL = 'https://www.nasdaq.com/press-release/annual-changes-nasdaq-100-indexr-2025-12-13';

describe('dates', () => {
    it('reads US dates', () => {
        expect(parseUsDate('The date of this prospectus is September 13, 2023.')).toBe('2023-09-13');
        expect(parseUsDate('NEW YORK, Dec. 12, 2025 (GLOBE')).toBe('2025-12-12');
        expect(parseUsDate('Sept 31, 2025')).toBeNull();
        expect(parseUsDate('no date')).toBeNull();
        expect(addDays('2023-09-13', 180)).toBe('2024-03-11'); // through the 2024 leap day
    });

    it('does not split a sentence at Inc. or Dec.', () => {
        expect(sentences('Biogen Inc. (Nasdaq: BIIB), CDW Corporation. Next one.')).toEqual(['Biogen Inc. (Nasdaq: BIIB), CDW Corporation.', 'Next one.']);
    });
});

describe('a known 424B4 lock-up (A14)', () => {
    it('dates the lock-up expiry from the prospectus date and quotes the sentence', () => {
        const got = lockupFromProspectus(fixture('arm-424b4-excerpt.txt'), 'arm', ARM_URL);
        expect(got).toEqual([{
            symbol: 'ARM',
            type: 'lockup_expiry',
            date: '2024-03-11',
            quote: 'The number of ADSs available for sale immediately after this offering will be the number sold in this offering less any ADSs held by our directors, officers and the selling shareholder that are subject to lock-up agreements through 180 days after the date of this prospectus.',
            url: ARM_URL,
        }]);
    });

    it('proposes nothing without the prospectus date or the sentence', () => {
        const text = fixture('arm-424b4-excerpt.txt');
        expect(lockupFromProspectus(text.replace('The date of this prospectus is September 13, 2023.', ''), 'ARM', ARM_URL)).toEqual([]);
        expect(lockupFromProspectus(text.replace(/180 days after the date of this prospectus/, 'a period'), 'ARM', ARM_URL)).toEqual([]);
    });
});

describe('a known Nasdaq-100 change (A14)', () => {
    const got = nasdaq100Changes(fixture('nasdaq-100-2025-annual.txt'), NDX_URL);

    it('lists six additions and six removals effective December 22, 2025', () => {
        expect(got.filter((c) => c.type === 'index_add').map((c) => c.symbol)).toEqual(['ALNY', 'FER', 'INSM', 'MPWR', 'STX', 'WDC']);
        expect(got.filter((c) => c.type === 'index_remove').map((c) => c.symbol)).toEqual(['BIIB', 'CDW', 'GFS', 'LULU', 'ON', 'TTD']);
        expect(new Set(got.map((c) => c.date))).toEqual(new Set(['2025-12-22']));
        expect(got.every((c) => c.url === NDX_URL)).toBe(true);
    });

    it('quotes the sentence that names the company', () => {
        const alny = got.find((c) => c.symbol === 'ALNY')!;
        expect(alny.quote.startsWith('The following six companies will be added to the Index:')).toBe(true);
        expect(alny.quote).toContain('Alnylam Pharmaceuticals, Inc. (Nasdaq: ALNY)');
        expect(got.find((c) => c.symbol === 'TTD')!.quote).toContain('The Trade Desk, Inc. (Nasdaq: TTD)');
        expect(got.some((c) => c.symbol === 'NDAQ')).toBe(false); // the issuer in the dateline is not a change
    });

    it('needs the effective date', () => {
        expect(nasdaq100Changes(fixture('nasdaq-100-2025-annual.txt').replace('effective', 'final'), NDX_URL)).toEqual([]);
    });
});

describe('EDGAR insider filings', () => {
    const json = {
        cik: '0001973239',
        filings: { recent: {
            form: ['4', '144', '10-Q', '144'],
            filingDate: ['2025-06-03', '2025-06-02', '2025-05-30', '2025-01-02'],
            accessionNumber: ['0001-25-000003', '0001959173-25-003416', '0001-25-000001', '0001-25-000000'],
            primaryDocument: ['xslF345X05/wk-form4.xml', '', 'q.htm', ''],
            primaryDocDescription: ['FORM 4', '', '10-Q', ''],
        } },
    };
    it('keeps Form 144 and Form 4 since a date, linking each filing', () => {
        const got = insiderFilings(json, 'arm', '2025-03-01');
        expect(got.map((c) => [c.type, c.date])).toEqual([['form4', '2025-06-03'], ['form144', '2025-06-02']]);
        expect(got[1].url).toBe('https://www.sec.gov/Archives/edgar/data/1973239/000195917325003416/0001959173-25-003416-index.htm');
        expect(got[0].quote).toBe('Form 4 filed 2025-06-03, accession 0001-25-000003: FORM 4');
        expect(insiderFilings({}, 'ARM', '2025-01-01')).toEqual([]);
    });
});
