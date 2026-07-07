import type { AIAssistInput, AIDiscussionInput, AIHumanLikeSpeechInput, AISpeechInput, AIVoteInput } from "./ai-types";

export interface AIProvider {
  generateSpeech(input: AISpeechInput): Promise<string>;
  generateDiscussion(input: AIDiscussionInput): Promise<string>;
  generateVote(input: AIVoteInput): Promise<string>;
  generateHumanLikeSpeech?(input: AIHumanLikeSpeechInput): Promise<string>;
  generateTopic?(): Promise<string>;
  generateAssist?(input: AIAssistInput): Promise<string>;
}
