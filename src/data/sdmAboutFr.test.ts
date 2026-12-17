import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { aboutParts } from './sdmAboutFr';

const robin = {
  taxonomy: { summary: 'This species was modelled with the GBIF records published under <i>Turdus migratorius</i>.', notes: [] },
  predictors: { summary: 'Based on our gradient boosting model (one of the four models used in our workflow), the predicted distribution of <i>Turdus migratorius</i> relied most on minimum temperature of the coldest month, maximum temperature of the warmest month, and urban cover.', covariates: ['Bio_6', 'Bio_5', 'Portion.Urban'] },
  breeding_window: { summary: 'To model the breeding-season distribution of <i>Turdus migratorius</i>, we filtered occurrence points based on the breeding window defined by eBird (May 17th to July 26th).', window_source: 'ebird_name', resident: false, widened: false, start: '05-17', end: '07-26', ebird_start: '05-17', ebird_end: '07-26', window_days: 71 },
};

describe('aboutParts', () => {
  it('keeps the English sentences in English', () => {
    assert.deepEqual(aboutParts(robin, false).map(p => p.lang), ['en', 'en', 'en']);
    assert.equal(aboutParts(robin, false)[0].text, robin.taxonomy.summary);
  });

  it('rebuilds every robin sentence in French', () => {
    assert.deepEqual(aboutParts(robin, true), [
      { lang: 'fr', text: 'Cette espèce a été modélisée avec les observations GBIF publiées sous <i>Turdus migratorius</i>.' },
      { lang: 'fr', text: "Selon notre modèle de gradient boosting (l'un des quatre modèles de notre méthode), la distribution prédite de <i>Turdus migratorius</i> dépend surtout de la température minimale du mois le plus froid, de la température maximale du mois le plus chaud et du couvert urbain." },
      { lang: 'fr', text: 'Pour modéliser la distribution en saison de nidification de <i>Turdus migratorius</i>, nous avons filtré les observations selon la saison de nidification définie par eBird (du 17 mai au 26 juillet).' },
    ]);
  });

  it('handles widened, group-mean and resident windows', () => {
    const bw = (b: object) => aboutParts({ breeding_window: { summary: 'x <i>Sp a</i>', ...b } }, true)[0];
    assert.equal(bw({ window_source: 'ebird_synonym', resident: false, widened: true, start: '05-23', end: '07-06', ebird_start: '05-31', ebird_end: '06-28', window_days: 45 }).text,
      'Pour modéliser la distribution en saison de nidification de <i>Sp a</i>, nous avons filtré les observations selon la saison de nidification définie par eBird (du 31 mai au 28 juin), élargie à 45 jours (du 23 mai au 6 juillet).');
    assert.equal(bw({ window_source: 'genus_mean', resident: false, widened: true, start: '06-06', end: '07-20', window_days: 45 }).text,
      'Pour modéliser la distribution en saison de nidification de <i>Sp a</i>, nous avons filtré les observations selon la saison de nidification eBird moyenne des espèces nord-américaines de son genre, élargie à 45 jours (du 6 juin au 20 juillet).');
    assert.equal(bw({ window_source: 'family_mean', resident: false, widened: false, start: '05-01', end: '08-04' }).text,
      'Pour modéliser la distribution en saison de nidification de <i>Sp a</i>, nous avons filtré les observations selon la saison de nidification eBird moyenne des espèces nord-américaines de sa famille (du 1er mai au 4 août).');
    assert.match(bw({ window_source: 'ebird_resident', resident: true }).text, /de tous les mois, car eBird considère cette espèce comme résidente/);
    assert.match(aboutParts({ breeding_window: { summary: 'x <i>Aphelocoma w</i>', window_source: 'ebird_resident', resident: true } }, true)[0].text, /répartition d'<i>Aphelocoma w<\/i>,/);
  });

  it('falls back to English for anything it cannot rebuild', () => {
    const odd = aboutParts({
      taxonomy: { summary: 'Some other wording', notes: ['A note.'] },
      predictors: { summary: 'Relied on <i>Sp a</i> stuff.', covariates: ['Bio_6', 'NewCovariate'] },
      breeding_window: { summary: 'x <i>Sp a</i>', window_source: 'something_new', resident: false, widened: false, start: '05-01', end: '06-01' },
    }, true);
    assert.deepEqual(odd.map(p => p.lang), ['en', 'en', 'en', 'en']);
    assert.deepEqual(aboutParts({}, true), []);
  });
});
