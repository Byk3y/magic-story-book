import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  BookOpen, 
  Sparkles, 
  Volume2, 
  VolumeX, 
  ChevronLeft, 
  ChevronRight, 
  MessageCircle, 
  X, 
  Send, 
  Loader2, 
  Plus,
  Image as ImageIcon,
  Play
} from 'lucide-react';
import { storyService, Story, StoryPage } from './services/geminiService';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

declare global {
  interface Window {
    aistudio: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}

export default function App() {
  const [step, setStep] = useState<'landing' | 'generating' | 'reading'>('landing');
  const [topic, setTopic] = useState('');
  const [story, setStory] = useState<Story | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const currentPageRef = useRef(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatMessages, setChatMessages] = useState<{ role: 'user' | 'bot', text: string }[]>([]);
  const [imageSize, setImageSize] = useState<'1K' | '2K' | '4K'>('1K');
  const [hasApiKey, setHasApiKey] = useState(false);

  useEffect(() => {
    const checkApiKey = async () => {
      if (window.aistudio) {
        const selected = await window.aistudio.hasSelectedApiKey();
        setHasApiKey(selected);
      }
    };
    checkApiKey();
  }, []);

  const handleOpenKeySelector = async () => {
    if (window.aistudio) {
      await window.aistudio.openSelectKey();
      setHasApiKey(true);
    }
  };

  const startStory = async () => {
    if (!topic.trim()) return;
    setStep('generating');
    try {
      const newStory = await storyService.generateStory(topic);
      setStory(newStory);
      setStep('reading');
      setCurrentPage(0);
      currentPageRef.current = 0;
      
      // Generate assets for all pages in parallel
      newStory.pages.forEach((_, index) => {
        generatePageAssets(index, newStory);
      });
    } catch (error) {
      console.error("Failed to generate story:", error);
      setStep('landing');
    }
  };

  const generatePageAssets = async (pageIndex: number, currentStoryOverride?: Story) => {
    const activeStory = currentStoryOverride || story;
    if (!activeStory || !activeStory.pages[pageIndex]) return;
    
    const page = activeStory.pages[pageIndex];
    if (page.imageUrl && page.audioData) return;

    // Mark this specific page as generating
    setStory(prev => {
      if (!prev) return prev;
      const updatedPages = [...prev.pages];
      updatedPages[pageIndex] = { ...updatedPages[pageIndex], isGenerating: true };
      return { ...prev, pages: updatedPages };
    });

    try {
      const [imageUrl, audioData] = await Promise.all([
        page.imageUrl ? Promise.resolve(page.imageUrl) : storyService.generateIllustration(page.illustrationPrompt, imageSize),
        page.audioData ? Promise.resolve(page.audioData) : storyService.generateSpeech(page.text)
      ]);

      setStory(prev => {
        if (!prev) return prev;
        const updatedPages = [...prev.pages];
        updatedPages[pageIndex] = { 
          ...updatedPages[pageIndex], 
          imageUrl, 
          audioData, 
          isGenerating: false 
        };
        return { ...prev, pages: updatedPages };
      });
      
      // Only play audio if it's the current page
      if (pageIndex === currentPageRef.current && !isMuted && audioData) {
        playAudio(audioData);
      }
    } catch (error: any) {
      console.error(`Failed to generate assets for page ${pageIndex}:`, error);
      
      setStory(prev => {
        if (!prev) return prev;
        const updatedPages = [...prev.pages];
        updatedPages[pageIndex] = { ...updatedPages[pageIndex], isGenerating: false };
        return { ...prev, pages: updatedPages };
      });

      const errorMsg = error?.message?.toLowerCase() || "";
      if (errorMsg.includes("permission") || errorMsg.includes("403") || errorMsg.includes("not found")) {
        setHasApiKey(false);
        if (errorMsg.includes("not found")) {
          alert("There was an issue with your API key. Please try connecting it again!");
        } else {
          alert("It looks like we need a paid API key for illustrations. Please click 'Connect API Key' at the top!");
        }
      }
    }
  };

  const audioContextRef = useRef<AudioContext | null>(null);
  const currentSourceRef = useRef<AudioBufferSourceNode | null>(null);

  const playAudio = async (base64Data: string) => {
    try {
      // Stop current audio if playing
      if (currentSourceRef.current) {
        try {
          currentSourceRef.current.stop();
        } catch (e) {}
      }

      if (!audioContextRef.current) {
        audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
      }
      const ctx = audioContextRef.current;
      
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      // Extract raw base64 if it has a data URI prefix
      const base64 = base64Data.includes('base64,') ? base64Data.split('base64,')[1] : base64Data;
      
      const binaryString = window.atob(base64);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      // Gemini TTS returns 16-bit PCM, mono, 24000Hz
      const pcmData = new Int16Array(bytes.buffer);
      const audioBuffer = ctx.createBuffer(1, pcmData.length, 24000);
      const channelData = audioBuffer.getChannelData(0);

      for (let i = 0; i < pcmData.length; i++) {
        // Convert 16-bit PCM to float [-1, 1]
        channelData[i] = pcmData[i] / 32768;
      }

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      source.start();
      currentSourceRef.current = source;
    } catch (e) {
      console.error("Error playing audio:", e);
    }
  };

  const handlePlayAudio = () => {
    if (story && story.pages[currentPage].audioData) {
      playAudio(story.pages[currentPage].audioData);
    }
  };

  const handleNextPage = () => {
    if (story && currentPage < story.pages.length - 1) {
      const next = currentPage + 1;
      setCurrentPage(next);
      currentPageRef.current = next;
      
      // If assets aren't ready, they should already be generating from startStory
      // But we can check and play audio if it's already there
      const nextPage = story.pages[next];
      if (nextPage.audioData && !isMuted) {
        playAudio(nextPage.audioData);
      }
    }
  };

  const handlePrevPage = () => {
    if (currentPage > 0) {
      const prev = currentPage - 1;
      setCurrentPage(prev);
      currentPageRef.current = prev;
      
      if (story && story.pages[prev].audioData && !isMuted) {
        playAudio(story.pages[prev].audioData);
      }
    }
  };

  const handleSendMessage = async () => {
    if (!chatInput.trim()) return;
    const userMsg = chatInput;
    setChatInput('');
    setChatMessages(prev => [...prev, { role: 'user', text: userMsg }]);
    
    try {
      const response = await storyService.chat(userMsg);
      setChatMessages(prev => [...prev, { role: 'bot', text: response }]);
    } catch (error) {
      console.error("Chat error:", error);
    }
  };

  return (
    <div className="min-h-screen bg-[#FDFCF0] text-[#4A4A40] font-serif selection:bg-[#E6E6D6]">
      {/* Header */}
      <header className="p-6 flex justify-between items-center border-b border-[#E6E6D6]">
        <div className="flex items-center gap-2 cursor-pointer" onClick={() => setStep('landing')}>
          <div className="w-10 h-10 bg-[#5A5A40] rounded-full flex items-center justify-center text-white">
            <BookOpen size={20} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Magic Storybook</h1>
        </div>
        
        <div className="flex items-center gap-4">
          {!hasApiKey && (
            <button 
              onClick={handleOpenKeySelector}
              className="text-xs px-3 py-1.5 bg-amber-100 text-amber-800 rounded-full border border-amber-200 hover:bg-amber-200 transition-colors"
            >
              Connect API Key for Images
            </button>
          )}
          <button 
            onClick={() => setIsMuted(!isMuted)}
            className="p-2 hover:bg-[#E6E6D6] rounded-full transition-colors"
          >
            {isMuted ? <VolumeX size={24} /> : <Volume2 size={24} />}
          </button>
          <button 
            onClick={() => setIsChatOpen(true)}
            className="p-2 hover:bg-[#E6E6D6] rounded-full transition-colors"
          >
            <MessageCircle size={24} />
          </button>
        </div>
      </header>

      <main className="max-w-5xl mx-auto p-8">
        <AnimatePresence mode="wait">
          {step === 'landing' && (
            <motion.div 
              key="landing"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center text-center space-y-8 py-20"
            >
              <div className="space-y-4">
                <h2 className="text-6xl font-black text-[#2A2A20]">What adventure shall we go on today?</h2>
                <p className="text-xl text-[#6A6A50] max-w-2xl mx-auto">
                  Tell me a topic, and I'll write a magical story just for you, with beautiful pictures and a friendly voice.
                </p>
              </div>

              <div className="w-full max-w-xl space-y-6">
                <div className="relative">
                  <input 
                    type="text"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="e.g. A brave squirrel who found a giant acorn..."
                    className="w-full p-6 pr-16 text-xl rounded-3xl border-2 border-[#E6E6D6] bg-white focus:border-[#5A5A40] focus:outline-none transition-all shadow-sm"
                    onKeyDown={(e) => e.key === 'Enter' && startStory()}
                  />
                  <button 
                    onClick={startStory}
                    disabled={!topic.trim()}
                    className="absolute right-3 top-3 bottom-3 px-6 bg-[#5A5A40] text-white rounded-2xl hover:bg-[#4A4A30] disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center gap-2"
                  >
                    <Sparkles size={20} />
                    <span>Create</span>
                  </button>
                </div>

                <div className="flex items-center justify-center gap-6 text-sm font-sans uppercase tracking-widest text-[#8A8A70]">
                  <span>Image Quality:</span>
                  {(['1K', '2K', '4K'] as const).map((size) => (
                    <button
                      key={size}
                      onClick={() => setImageSize(size)}
                      className={cn(
                        "px-3 py-1 rounded-full border transition-all",
                        imageSize === size 
                          ? "bg-[#5A5A40] text-white border-[#5A5A40]" 
                          : "border-[#E6E6D6] hover:border-[#5A5A40]"
                      )}
                    >
                      {size}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-6 w-full max-w-3xl pt-12">
                {[
                  { icon: <Sparkles />, title: "AI Stories", desc: "Unique tales every time" },
                  { icon: <ImageIcon />, title: "Illustrations", desc: "Generated as you read" },
                  { icon: <Volume2 />, title: "Read Aloud", desc: "Warm, friendly narration" }
                ].map((feature, i) => (
                  <div key={i} className="p-6 bg-white rounded-3xl border border-[#E6E6D6] flex flex-col items-center gap-3 shadow-sm">
                    <div className="text-[#5A5A40]">{feature.icon}</div>
                    <h3 className="font-bold">{feature.title}</h3>
                    <p className="text-xs text-[#8A8A70] font-sans">{feature.desc}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          )}

          {step === 'generating' && (
            <motion.div 
              key="generating"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center py-40 space-y-6"
            >
              <div className="relative">
                <div className="w-24 h-24 border-4 border-[#E6E6D6] border-t-[#5A5A40] rounded-full animate-spin" />
                <div className="absolute inset-0 flex items-center justify-center text-[#5A5A40]">
                  <Sparkles size={32} />
                </div>
              </div>
              <div className="text-center space-y-2">
                <h2 className="text-3xl font-bold">Mixing the magic ink...</h2>
                <p className="text-[#8A8A70]">Writing your special story about "{topic}"</p>
              </div>
            </motion.div>
          )}

          {step === 'reading' && story && (
            <motion.div 
              key="reading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-8"
            >
              <div className="flex justify-between items-end">
                <h2 className="text-4xl font-black text-[#2A2A20]">{story.title}</h2>
                <div className="text-sm font-sans text-[#8A8A70] uppercase tracking-widest">
                  Page {currentPage + 1} of {story.pages.length}
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 items-center">
                <div className="aspect-square bg-white rounded-[40px] overflow-hidden border-8 border-white shadow-2xl relative group">
                  <AnimatePresence mode="wait">
                    {story.pages[currentPage].imageUrl ? (
                      <motion.img 
                        key={story.pages[currentPage].imageUrl}
                        initial={{ opacity: 0, scale: 1.1 }}
                        animate={{ opacity: 1, scale: 1 }}
                        src={story.pages[currentPage].imageUrl}
                        alt="Story illustration"
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-[#F5F5F0] text-[#8A8A70] space-y-4">
                        <Loader2 className="animate-spin" size={48} />
                        <p className="font-sans text-sm uppercase tracking-widest">Painting the picture...</p>
                      </div>
                    )}
                  </AnimatePresence>
                  
                  {story.pages[currentPage].isGenerating && (
                    <div className="absolute inset-0 bg-black/10 backdrop-blur-[2px] flex items-center justify-center">
                      <div className="bg-white/90 px-4 py-2 rounded-full shadow-lg flex items-center gap-2 text-sm font-sans">
                        <Loader2 className="animate-spin" size={16} />
                        <span>Generating magic...</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-8">
                  <div className="bg-white p-10 rounded-[40px] shadow-xl border border-[#E6E6D6] min-h-[300px] flex flex-col justify-center relative group/text">
                    <p className="text-3xl leading-relaxed text-[#4A4A30]">
                      {story.pages[currentPage].text}
                    </p>
                    
                    {story.pages[currentPage].audioData && (
                      <motion.button
                        initial={{ opacity: 0, scale: 0.9 }}
                        animate={{ opacity: 1, scale: 1 }}
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={handlePlayAudio}
                        className="absolute bottom-6 right-6 p-4 bg-[#5A5A40] text-white rounded-full shadow-lg hover:bg-[#4A4A30] transition-all flex items-center gap-2"
                      >
                        <Play size={20} fill="currentColor" />
                        <span className="text-sm font-bold pr-1">Listen</span>
                      </motion.button>
                    )}
                  </div>

                  <div className="flex items-center gap-4">
                    <button 
                      onClick={handlePrevPage}
                      disabled={currentPage === 0}
                      className="p-4 bg-white border border-[#E6E6D6] rounded-2xl hover:bg-[#F5F5F0] disabled:opacity-30 transition-all shadow-sm"
                    >
                      <ChevronLeft size={32} />
                    </button>
                    
                    <div className="flex-1 h-2 bg-[#E6E6D6] rounded-full overflow-hidden">
                      <motion.div 
                        className="h-full bg-[#5A5A40]"
                        initial={{ width: 0 }}
                        animate={{ width: `${((currentPage + 1) / story.pages.length) * 100}%` }}
                      />
                    </div>

                    <button 
                      onClick={handleNextPage}
                      disabled={currentPage === story.pages.length - 1 || story.pages[currentPage].isGenerating}
                      className="p-4 bg-[#5A5A40] text-white rounded-2xl hover:bg-[#4A4A30] disabled:opacity-50 transition-all shadow-lg"
                    >
                      {currentPage === story.pages.length - 1 ? <Sparkles size={32} /> : <ChevronRight size={32} />}
                    </button>
                  </div>
                  
                  {currentPage === story.pages.length - 1 && (
                    <motion.button
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      onClick={() => setStep('landing')}
                      className="w-full py-4 border-2 border-dashed border-[#5A5A40] rounded-2xl text-[#5A5A40] font-bold hover:bg-[#5A5A40]/5 transition-all flex items-center justify-center gap-2"
                    >
                      <Plus size={20} />
                      <span>Start a New Adventure</span>
                    </motion.button>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Chat Sidebar */}
      <AnimatePresence>
        {isChatOpen && (
          <>
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsChatOpen(false)}
              className="fixed inset-0 bg-black/20 backdrop-blur-sm z-40"
            />
            <motion.div 
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              className="fixed right-0 top-0 bottom-0 w-full max-w-md bg-white shadow-2xl z-50 flex flex-col"
            >
              <div className="p-6 border-b flex justify-between items-center bg-[#5A5A40] text-white">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center">
                    <Sparkles size={20} />
                  </div>
                  <div>
                    <h3 className="font-bold">Barnaby the Owl</h3>
                    <p className="text-xs opacity-80">Story Assistant</p>
                  </div>
                </div>
                <button onClick={() => setIsChatOpen(false)} className="p-2 hover:bg-white/10 rounded-full">
                  <X size={24} />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-6 space-y-4 bg-[#FDFCF0]/50">
                {chatMessages.length === 0 && (
                  <div className="text-center py-10 space-y-4">
                    <div className="w-20 h-20 bg-white rounded-full mx-auto flex items-center justify-center text-[#5A5A40] shadow-sm">
                      <Sparkles size={40} />
                    </div>
                    <p className="text-[#8A8A70]">Hoot hoot! I'm Barnaby. Ask me anything about your story or for a new idea!</p>
                  </div>
                )}
                {chatMessages.map((msg, i) => (
                  <div key={i} className={cn(
                    "flex flex-col max-w-[85%]",
                    msg.role === 'user' ? "ml-auto items-end" : "items-start"
                  )}>
                    <div className={cn(
                      "p-4 rounded-2xl text-sm leading-relaxed",
                      msg.role === 'user' 
                        ? "bg-[#5A5A40] text-white rounded-tr-none" 
                        : "bg-white border border-[#E6E6D6] text-[#4A4A30] rounded-tl-none shadow-sm"
                    )}>
                      {msg.text}
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-6 border-t bg-white">
                <div className="flex gap-2">
                  <input 
                    type="text"
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                    placeholder="Ask Barnaby a question..."
                    className="flex-1 p-3 rounded-xl border border-[#E6E6D6] focus:border-[#5A5A40] focus:outline-none text-sm font-sans"
                  />
                  <button 
                    onClick={handleSendMessage}
                    className="p-3 bg-[#5A5A40] text-white rounded-xl hover:bg-[#4A4A30] transition-colors"
                  >
                    <Send size={20} />
                  </button>
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Footer */}
      <footer className="fixed bottom-6 left-6 text-[#8A8A70] text-xs font-sans uppercase tracking-[0.2em]">
        Magic Storybook v1.0 • Powered by Gemini
      </footer>
    </div>
  );
}
