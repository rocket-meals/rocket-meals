import { describe, expect, it } from '@jest/globals';
import { ALL_TRANSLATION_LANGUAGES, commonTranslations } from 'repo-depkit-common/src/translations';
import { AppFeedbackClarificationHelper } from '../AppFeedbackClarificationHelper';

const debugTitle = (language: string) => commonTranslations.debug_request_default_title?.[language as 'de'] as string;
const debugContent = (language: string) => commonTranslations.debug_request_default_content?.[language as 'de'] as string;

describe('AppFeedbackClarificationHelper', () => {
  it('asks back for a bare debug request in every language', () => {
    for (const language of ALL_TRANSLATION_LANGUAGES) {
      expect(AppFeedbackClarificationHelper.needsClarification({ title: debugTitle(language), content: debugContent(language), positive: false })).toBe(true);
      expect(AppFeedbackClarificationHelper.needsClarification({ title: debugTitle(language), content: debugContent(language), positive: null })).toBe(true);
    }
  });

  it('recognises the debug texts regardless of case and surrounding spaces', () => {
    expect(AppFeedbackClarificationHelper.isDebugRequestText(`  ${debugContent('de').toUpperCase()}  `)).toBe(true);
    expect(AppFeedbackClarificationHelper.isDebugRequestText('Die Speisekarte lädt nicht')).toBe(false);
    expect(AppFeedbackClarificationHelper.isDebugRequestText(null)).toBe(false);
  });

  it('asks back for empty or very short feedback', () => {
    expect(AppFeedbackClarificationHelper.needsClarification({ title: null, content: null })).toBe(true);
    expect(AppFeedbackClarificationHelper.needsClarification({ title: 'Bug', content: '' })).toBe(true);
    expect(AppFeedbackClarificationHelper.needsClarification({ title: 'test', content: '???' })).toBe(true);
    expect(AppFeedbackClarificationHelper.needsClarification({ title: 'Hilfe', content: '123 !!' })).toBe(true);
  });

  it('does not ask back when the user describes the problem', () => {
    expect(AppFeedbackClarificationHelper.needsClarification({ title: 'App stürzt ab', content: '' })).toBe(false);
    expect(AppFeedbackClarificationHelper.needsClarification({ title: 'Speiseplan', content: 'Die Preise fehlen heute' })).toBe(false);
    // The user wrote a title, the debug button only filled in the content.
    expect(AppFeedbackClarificationHelper.needsClarification({ title: 'Login geht nicht mehr', content: debugContent('de') })).toBe(false);
    expect(AppFeedbackClarificationHelper.needsClarification({ title: '无法加载', content: '' })).toBe(false);
  });

  it('never asks back for praise', () => {
    expect(AppFeedbackClarificationHelper.needsClarification({ title: 'Top', content: '', positive: true })).toBe(false);
    expect(AppFeedbackClarificationHelper.needsClarification({ title: debugTitle('de'), content: debugContent('de'), positive: true })).toBe(false);
  });

  it('counts only letters, CJK characters weighted', () => {
    expect(AppFeedbackClarificationHelper.countUserLetters({ title: 'Ab 12!', content: 'c' })).toBe(3);
    expect(AppFeedbackClarificationHelper.countUserLetters({ title: '加载', content: null })).toBe(2 * AppFeedbackClarificationHelper.CJK_CHARACTER_WEIGHT);
    expect(AppFeedbackClarificationHelper.countUserLetters({ title: debugTitle('en'), content: debugContent('en') })).toBe(0);
  });
});
