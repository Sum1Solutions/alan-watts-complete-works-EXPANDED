import React, { useState, useRef, useEffect } from 'react';
import { getContentRecommendations } from './data.enhanced.js';

export default function ChatBot({ currentTab = 'books', isEmbedded = false, showThemeToggle = false, onContentRequest = null }) {
  const [isOpen, setIsOpen] = useState(true);
  const [messages, setMessages] = useState([
    { role: 'assistant', content: "Hello! I'm Sum1namedAlan, an AI study companion for the work of [Alan Watts](https://en.wikipedia.org/wiki/Alan_Watts) (1915-1973). I'm not Alan Watts and I don't speak as him. I can talk through his ideas in something like his manner, tell you which book or talk an idea comes from, and help you find your way around the library on this page.\n\nThese are ideas to think with, not therapy or advice. What are you curious about?" }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [lastKnownTab, setLastKnownTab] = useState(currentTab);
  const messagesContainerRef = useRef(null);
  const inputRef = useRef(null);
  
  // Theme toggle state and logic (only when showThemeToggle is true)
  const [theme, setTheme] = useState(() => {
    if (!showThemeToggle) return 'light';
    if (typeof window !== 'undefined') {
      const savedTheme = localStorage.getItem('theme')
      if (savedTheme) return savedTheme
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
    }
    return 'light'
  });

  useEffect(() => {
    if (!showThemeToggle) return;
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme, showThemeToggle]);

  const toggleTheme = () => {
    if (!showThemeToggle) return;
    setTheme(prev => prev === 'light' ? 'dark' : 'light')
  };
  
  const scrollToBottom = () => {
    if (messagesContainerRef.current) messagesContainerRef.current.scrollTop = messagesContainerRef.current.scrollHeight;
  };

  const renderMessageContent = (content, role) => {
    // Simple markdown-like link parsing for [text](url)
    const linkRegex = /\[([^\]]+)\]\(([^)]+)\)/g;
    const parts = [];
    let lastIndex = 0;
    let match;

    while ((match = linkRegex.exec(content)) !== null) {
      // Add text before link
      if (match.index > lastIndex) {
        parts.push(content.substring(lastIndex, match.index));
      }
      
      // Add link
      parts.push(
        <a 
          key={match.index}
          href={match[2]} 
          target="_blank" 
          rel="noopener noreferrer"
          style={{
            color: role === 'user' ? 'var(--chat-fill-ink)' : 'var(--primary)',
            textDecoration: 'underline',
            fontWeight: 500
          }}
        >
          {match[1]}
        </a>
      );
      
      lastIndex = match.index + match[0].length;
    }
    
    // Add remaining text
    if (lastIndex < content.length) {
      parts.push(content.substring(lastIndex));
    }
    
    // Split by newlines and add line breaks
    const result = [];
    parts.forEach((part, index) => {
      if (typeof part === 'string') {
        const lines = part.split('\n');
        lines.forEach((line, lineIndex) => {
          if (lineIndex > 0) result.push(<br key={`br-${index}-${lineIndex}`} />);
          if (line) result.push(line);
        });
      } else {
        result.push(part);
      }
    });
    
    return result.length ? result : content;
  };
  
  useEffect(() => {
    if (messages.length > 1) scrollToBottom();
  }, [messages, isLoading]);

  // Send lightweight context update when tab changes
  useEffect(() => {
    if (currentTab !== lastKnownTab) {
      // Only send update if there are previous messages (user has interacted)
      if (messages.length > 1) {
        const tabNames = {
          books: 'Books',
          kqed: 'KQED Series',
          essentials: 'Essential Lectures',
          works: 'The Works'
        };
        
        const contextMessage = {
          role: 'system',
          content: `[User switched to viewing ${tabNames[currentTab]} section]`,
          isContextUpdate: true
        };
        
        setMessages(prev => [...prev, contextMessage]);
      }
      setLastKnownTab(currentTab);
    }
  }, [currentTab, lastKnownTab, messages.length]);
  
  const sendMessage = async () => {
    if (!input.trim() || isLoading) return;
    
    const userMessage = input.trim();
    setInput('');
    setMessages(prev => [...prev, { role: 'user', content: userMessage }]);
    setIsLoading(true);
    
    try {
      // Filter out context updates from history but include them in the recent context
      const recentMessages = messages.slice(-8); // Get more messages to account for context updates
      const conversationHistory = recentMessages.filter(msg => !msg.isContextUpdate);
      const contextUpdates = recentMessages.filter(msg => msg.isContextUpdate);


      // Use production API for both dev and production
      const apiUrl = window.location.hostname === 'localhost' 
        ? 'https://master.alan-watts-complete-works.pages.dev/api/watts-chat'
        : '/api/watts-chat';
      
      const response = await fetch(apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userMessage,
          history: conversationHistory.slice(-6), // Send recent conversation
          currentSection: currentTab,
          contextUpdates: contextUpdates // Include recent context switches
        })
      });
      
      console.log('Response status:', response.status);
      
      if (!response.ok) {
        const errorText = await response.text();
        console.error('Response not OK:', response.status, errorText);
        throw new Error(`HTTP ${response.status}: ${errorText}`);
      }
      
      const data = await response.json();
      
      if (data.response) {
        setMessages(prev => [...prev, { 
          role: 'assistant', 
          content: data.response 
        }]);
        
        // Get content recommendations based on user message and AI response
        const recommendations = getContentRecommendations(userMessage + ' ' + data.response);
        if (recommendations.length > 0 && onContentRequest) {
          onContentRequest({
            type: 'recommendations',
            content: recommendations,
            context: 'Based on our conversation, you might find these resources helpful'
          });
        }
      } else {
        throw new Error('No response received');
      }
    } catch (error) {
      console.error('Chat error:', error);
      setMessages(prev => [...prev, { 
        role: 'assistant', 
        content: `Ah, it seems we've hit a bit of a snag in the cosmic machinery! Error: ${error.message}. Perhaps try again in a moment.` 
      }]);
    } finally {
      setIsLoading(false);
      // Ensure input stays focused after message is sent
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  };
  
  // Always show the chat now - no floating button mode
  
  const isMobile = typeof window !== 'undefined' && window.innerWidth < 1024;
  
  const containerStyle = {
    width: '100%',
    height: isMobile ? '400px' : '100vh',
    borderRadius: isMobile ? '12px 12px 0 0' : '0',
    boxShadow: isMobile ? '0 -10px 30px rgba(0,0,0,0.25)' : 'none',
    display: 'flex',
    flexDirection: 'column',
    fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    border: isMobile ? '1px solid rgba(102, 126, 234, 0.2)' : 'none',
    borderRight: isMobile ? 'none' : '2px solid var(--border)',
    position: 'relative',
    background: 'var(--chat-bg)'
  };

  return (
    <div style={containerStyle}>
      {/* Header */}
      <div style={{
        padding: '20px',
        background: 'var(--chat-fill)',
        color: 'var(--chat-fill-ink)',
        borderRadius: '2px 2px 0 0',
        display: 'flex',
        justifyContent: showThemeToggle ? 'space-between' : 'center',
        alignItems: 'center'
      }}>
        <div style={{ fontWeight: 600, fontSize: '28px', textAlign: 'center', flex: showThemeToggle ? 1 : 'none' }}>Sum1NamedAlan</div>
        {showThemeToggle && (
          <button
            onClick={toggleTheme}
            style={{
              padding: '6px 12px',
              border: '1px solid rgba(255,255,255,0.3)',
              borderRadius: '20px',
              background: 'rgba(255,255,255,0.1)',
              color: 'white',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '18px',
              minWidth: '44px',
              height: '32px',
              marginLeft: '16px'
            }}
            title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
          >
            {theme === 'light' ? '🌙' : '☀️'}
          </button>
        )}
      </div>
      
      {/* Messages */}
      <div ref={messagesContainerRef} style={{
        flex: 1,
        overflowY: 'auto',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '16px'
      }}>
        {messages.map((msg, i) => {
          // Don't render context update messages
          if (msg.isContextUpdate) return null;
          
          return (
          <div 
            key={i}
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: msg.role === 'user' ? 'flex-end' : 'flex-start'
            }}
          >
            <div style={{
            maxWidth: isMobile ? '100%' : '85%',
              padding: '12px 16px',
            borderRadius: '2px',
              background: msg.role === 'user' 
              ? 'var(--chat-fill)'
                : 'var(--card)',
            color: msg.role === 'user' ? 'var(--chat-fill-ink)' : 'var(--fg)',
            fontSize: '16px',
              lineHeight: '1.5'
            }}>
            {renderMessageContent(msg.content, msg.role)}
            </div>
            <div style={{
              fontSize: '10px',
              color: '#9ca3af',
              marginTop: '4px',
              paddingX: '4px'
            }}>
              {msg.role === 'user' ? 'You' : 'Sum1namedAlan'}
            </div>
          </div>
          );
        })}
        {isLoading && (
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            color: '#6b7280'
          }}>
            <div style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: '#6b7280',
              animation: 'pulse 1.5s ease-in-out infinite'
            }} />
            <div>Sum1namedAlan is thinking...</div>
          </div>
        )}
      </div>
      
      {/* Input */}
      <div style={{
        padding: '16px',
        borderTop: '1px solid #e5e7eb',
        display: 'flex',
        gap: '12px'
      }}>
        <input
          ref={inputRef}
          value={input}
          onChange={e => setInput(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && !e.shiftKey && input.trim() && sendMessage()}
          placeholder="Ask about Watts's ideas, books and talks..."
          disabled={isLoading}
          style={{
            flex: 1,
            padding: '10px 14px',
            border: '1px solid #d1d5db',
            borderRadius: '8px',
            fontSize: '16px', minWidth: 0, minHeight: '44px', boxSizing: 'border-box',
            transition: 'border-color 0.2s'
          }}
          onFocus={e => e.target.style.borderColor = 'var(--orange)'}
          onBlur={e => e.target.style.borderColor = 'var(--border)'}
        />
        <button
          onClick={sendMessage}
          disabled={isLoading || !input.trim()}
          style={{
            padding: '10px 20px',
            background: isLoading || !input.trim() 
              ? 'var(--border)'
              : 'var(--orange)',
            color: isLoading || !input.trim() ? 'var(--muted)' : 'white',
            border: 'none',
            borderRadius: '8px',
            fontWeight: 500,
            cursor: isLoading || !input.trim() ? 'default' : 'pointer',
            fontSize: '14px',
            transition: 'opacity 0.2s'
          }}
        >
          Send
        </button>
      </div>
      
      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 0.4; }
          50% { opacity: 1; }
        }
      `}</style>
    </div>
  );
}
