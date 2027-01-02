// How one location line is read (web/places.ts): which countries and regions it names, and when it is open to all.
// What the filters, chips and reasons make of it is in places.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLACE_WORDS, namesPlace, openLine, placeOf, placesIn, placesNamed, regionKeys, regionsFor } from '../../web/places.ts';

const names = (text: string, opts?: { whole?: boolean }) => placesNamed(text, opts).map((p) => p.where);
/** Each line with the places it names. */
const reads = (rows: [line: string, where: string[]][], opts?: { whole?: boolean }) => { for (const [line, where] of rows) assert.deepEqual(names(line, opts), where, line); };

test('a name is read as the longest place it is part of', () => {
  reads([
    ['South Africa', ['South Africa']], ['New Mexico', ['United States']], ['Mexico', ['Mexico']], ['Papua New Guinea', ['Papua New Guinea']], ['Northern Ireland', ['United Kingdom']],
    ['New South Wales', ['Australia']], ['Baja California', ['Mexico']], ['Dominican Republic', ['Dominican Republic']], ['North Korea', ['North Korea']], ['New England', ['United States']],
  ]);
});

test('each place once, in the order of the line, by whichever name it has', () => {
  reads([['USA, United States, Texas', ['United States']], ['Brasil / Argentina / Brazil', ['Brazil', 'Argentina']], ['Deutschland und Polska', ['Germany']], ['U.K. or Ireland', ['United Kingdom', 'Ireland']], ['Viet Nam', ['Vietnam']], ['Türkiye', ['Turkey']]]);
});

test('"us" is a country only in capitals, and no place is found inside another word', () => {
  reads([['Join us anywhere', []], ['US', ['United States']], ['Contact us in Spain', ['Spain']], ['Europeans', []], ['Indianapolis office', []], ['Chinatown', []], ['', []], ['Remote', []]]);
});

test('a state or province code says its country when the letters can mean only that', () => {
  reads([['Raleigh, NC', ['United States']], ['Toronto, ON', ['Canada']], ['Remote, TX', ['United States']], ['Seattle, WA 98101', ['United States']], ['US OR Canada', ['United States', 'Canada']], ['come IN', []], ['ok, ca', []]]);
});

test('where a code is used in two countries, the city before it decides', () => {
  reads([
    ['Wilmington, DE', ['United States']], ['Berlin, DE', ['Germany']], ['San Diego, CA', ['United States']], ['Milano, CO', ['Italy']], ['Boulder, CO', ['United States']], ['Bogotá, CO', ['Colombia']],
    ['Indianapolis, IN', ['United States']], ['Pune, IN', ['India']], ['Sydney, NS', ['Canada']], ['Perth, WA', ['Australia']], ['Florianópolis, SC', ['Brazil']], ['Charleston, SC', ['United States']],
    ['Warsaw, IN', ['United States']],
  ]);
});

test('a code that cannot be told stays unknown, unless the line itself settles it', () => {
  reads([['Somewhere, CA', []], ['London, CA', []], ['ME', []], ['Remote, CA, NY', ['United States']], ['San Ramon, CA, US', ['United States']]]);
});

test('a town with a country’s name is in its state, and a state after a city says which city it is', () => {
  reads([['Lebanon, TN', ['United States']], ['Holland, MI', ['United States']], ['Paris, Texas', ['United States']], ['Paris', ['France']], ['London, Ontario', ['Canada']], ['London, New York', ['United Kingdom', 'United States']]]);
});

test('Georgia is the state, and beside one of its cities the country', () => {
  reads([['Georgia', ['United States']], ['Atlanta, Georgia', ['United States']], ['Tbilisi, Georgia', ['Georgia']]]);
});

test('a region is named only when none of its countries is', () => {
  reads([['Germany, Europe', ['Germany']], ['Europe', ['Europe']], ['Canada or Europe', ['Canada', 'Europe']], ['Philippines, APAC', ['Philippines']], ['Latin America', ['LATAM']], ['LATAM / Latin America', ['LATAM']]]);
  const key = (t: string) => placesNamed(t).map((p) => p.key);
  assert.deepEqual([key('the EU'), key('European Union'), key('CET'), key('Europe')], [['eu'], ['eu'], ['europe'], ['europe']], 'the EU is not all of Europe');
});

test('whole: only places named as a whole, not their states and cities', () => {
  reads([['Austin, TX', []], ['Austin, Canada', ['Canada']], ['California, USA', ['United States']], ['Berlin', []]], { whole: true });
  assert.deepEqual(names('Austin, TX'), ['United States'], 'asking one way changes nothing for the other');
});

test('a role is limited only to countries and regions the rest of the app knows', () => {
  assert.deepEqual(placesIn('Southeast Asia').map((p) => p.where), []);
  assert.equal(placesNamed('Southeast Asia').length, 1);
  assert.deepEqual(placesIn('EMEA').map((p) => p.kind), ['region']);
  assert.deepEqual([namesPlace('Remote - CET'), namesPlace('Remote'), namesPlace('join us')], [true, false, false]);
});

test('open to every country: said outright, or "anywhere" with no place beside it', () => {
  for (const yes of ['Worldwide', 'Remote - World Wide', 'Anywhere in the world', 'Any country', 'Remote, anywhere', 'Global', 'US; Global', 'Anywhere, US or Canada']) assert.equal(openLine(yes), true, yes);
  for (const no of ['Anywhere in the US', 'US (Global team)', 'International Sales, Germany', 'Worldwide except Iran', 'Global, excluding US', 'Remote', 'Europe']) assert.equal(openLine(no), false, no);
});

test('the regions of a country, in both spellings', () => {
  assert.deepEqual(regionsFor(' Germany '), ['europe', 'eu', 'emea']);
  assert.deepEqual(regionsFor('Norway'), ['europe', 'emea'], 'not in the EU');
  assert.deepEqual(regionKeys('Mexico'), ['north america', 'americas', 'latam', 'latam']);
  for (const none of ['', null, undefined, 'Atlantis']) assert.deepEqual(regionsFor(none), []);
});

test('one word: its country or region, or nothing', () => {
  assert.deepEqual([placeOf('Scotland'), placeOf('asia-pacific'), placeOf('EU'), placeOf('Bavaria')], [{ kind: 'country', where: 'United Kingdom' }, { kind: 'region', where: 'APAC' }, { kind: 'region', where: 'Europe' }, null]);
  const re = new RegExp(PLACE_WORDS, 'i');
  assert.equal(re.exec('must live in new york city')![0], 'new york city', 'the longest first');
  assert.equal(re.test('nowhere'), false);
});
