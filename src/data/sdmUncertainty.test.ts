import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  AGREEMENT_COLORMAP,
  AGREEMENT_COLOURS,
  BIVARIATE_COLORMAP,
  agreementLabel,
  agreementModels,
  bivariateLabel,
} from './sdmUncertainty';

describe('model agreement layer', () => {
  it('reads the stored 0/25/50/75/100 bytes as 0-4 models, and overview averages as the nearest count', () => {
    assert.deepEqual([0, 25, 50, 75, 100].map(agreementModels), [0, 1, 2, 3, 4]);
    assert.equal(agreementModels(60), 2);
    assert.equal(agreementModels(63), 3);
    assert.equal(agreementModels(255), undefined);
    assert.equal(agreementModels(Number.NaN), undefined);
  });

  it('labels each cell with how many models agree', () => {
    assert.equal(agreementLabel(75, 'EN'), '3 of 4 models agree the species is present');
    assert.equal(agreementLabel(25, 'EN'), '1 of 4 models agree the species is present');
    assert.equal(agreementLabel(0, 'EN'), 'No model predicts the species here');
    assert.equal(agreementLabel(255, 'EN'), 'No data');
    assert.equal(agreementLabel(100, 'FR'), "4 modèles sur 4 prédisent la présence de l'espèce");
    assert.equal(agreementLabel(25, 'FR'), "1 modèle sur 4 prédit la présence de l'espèce");
    assert.equal(agreementLabel(-1, 'EN'), undefined);
  });

  it('runs from dark orange at 1 model to light at 4, leaving 0 models clear', () => {
    const lightness = [1, 2, 3, 4].map((n) => AGREEMENT_COLOURS[n].reduce((a, b) => a + b, 0));
    assert.deepEqual([...lightness].sort((a, b) => a - b), lightness);
    assert.deepEqual(AGREEMENT_COLORMAP.map(([range]) => range), [[12.5, 37.5], [37.5, 62.5], [62.5, 87.5], [87.5, 101]]);
    assert.deepEqual(AGREEMENT_COLORMAP[0][1], [179, 88, 6, 255]);
  });
});

describe('bivariate suitability x agreement layer', () => {
  it('uses the colour table embedded in the COG for classes 1-9', () => {
    assert.deepEqual(Object.keys(BIVARIATE_COLORMAP), ['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    assert.deepEqual(BIVARIATE_COLORMAP['1'], [230, 228, 217, 0], 'low suitability where all models agree is drawn clear');
    assert.deepEqual(BIVARIATE_COLORMAP['2'], [184, 168, 176, 255]);
    assert.deepEqual(BIVARIATE_COLORMAP['9'], [147, 0, 18, 255]);
  });

  it('names the suitability and agreement of each class', () => {
    assert.equal(bivariateLabel(1, 'EN'), 'Low suitability · All 4 models agree');
    assert.equal(bivariateLabel(5, 'EN'), 'Medium suitability · 3 of 4 models agree');
    assert.equal(bivariateLabel(9, 'EN'), 'High suitability · Models split 2–2');
    assert.equal(bivariateLabel(3, 'FR'), 'Convenance élevée · Les 4 modèles concordent');
    assert.equal(bivariateLabel(255, 'EN'), 'No data');
    assert.equal(bivariateLabel(0, 'EN'), undefined);
    assert.equal(bivariateLabel(4.5, 'EN'), undefined);
  });
});
