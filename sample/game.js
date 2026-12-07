const levels = [
  {
    name: 'Level 01 · The Great Outdoors', theme: 'NATURE, UP CLOSE', questions: [
      { q: 'What gives a flamingo its famously pink feathers?', answers: ['Eating shrimp and algae', 'Soaking up the sunset', 'A special kind of sunscreen', 'Their feathers are pink from birth'], correct: 0, explanation: 'Natural pigments in the algae and tiny shrimp flamingos eat give their feathers a rosy tint.' },
      { q: 'Which of these is actually a type of cloud?', answers: ['A cumulonimbus', 'A thunderblanket', 'A rainwhistle', 'A puffernimbus'], correct: 0, explanation: 'Cumulonimbus clouds are those towering, dramatic clouds that can bring thunderstorms.' },
      { q: 'What is a group of butterflies called?', answers: ['A kaleidoscope', 'A colorwheel', 'A flutter', 'A sprinkle'], correct: 0, explanation: 'A gathering of butterflies is delightfully called a kaleidoscope.' },
      { q: 'Which plant is known for closing its leaves when touched?', answers: ['Mimosa pudica', 'The sleepy sunflower', 'Venus flytrap', 'Wandering ivy'], correct: 0, explanation: 'Mimosa pudica is nicknamed the sensitive plant: a touch makes its leaflets fold up.' }
    ]
  },
  {
    name: 'Level 02 · Around the World', theme: 'PLACES & PLANET EARTH', questions: [
      { q: 'Which city is home to the famous Sagrada Família?', answers: ['Barcelona', 'Lisbon', 'Rome', 'Seville'], correct: 0, explanation: 'Antoni Gaudí’s extraordinary basilica is still being built in Barcelona.' },
      { q: 'What is the largest ocean on Earth?', answers: ['The Pacific Ocean', 'The Atlantic Ocean', 'The Indian Ocean', 'The Southern Ocean'], correct: 0, explanation: 'The Pacific stretches over more area than all the world’s land combined.' },
      { q: 'Which country has a maple leaf on its flag?', answers: ['Canada', 'Austria', 'Denmark', 'Switzerland'], correct: 0, explanation: 'Canada’s red-and-white flag has featured its iconic maple leaf since 1965.' },
      { q: 'What is the capital of New Zealand?', answers: ['Wellington', 'Auckland', 'Christchurch', 'Queenstown'], correct: 0, explanation: 'Wellington, on the southern tip of New Zealand’s North Island, is the capital.' }
    ]
  },
  {
    name: 'Level 03 · The Curious Corner', theme: 'SCIENCE & SURPRISING THINGS', questions: [
      { q: 'Which planet spins almost completely on its side?', answers: ['Uranus', 'Mars', 'Venus', 'Neptune'], correct: 0, explanation: 'Uranus is tilted by about 98 degrees, so it practically rolls around the Sun.' },
      { q: 'What is the tiny dot above a lowercase “i” called?', answers: ['A tittle', 'A jot', 'A diacritic', 'A spark'], correct: 0, explanation: 'It’s called a tittle! The same name works for the dot above a lowercase “j.”' },
      { q: 'Which animal has three hearts?', answers: ['The octopus', 'The sea turtle', 'The jellyfish', 'The blue whale'], correct: 0, explanation: 'An octopus has three hearts: two send blood to its gills and one to the rest of its body.' },
      { q: 'Which of these materials was invented first?', answers: ['Glass', 'Paper', 'Concrete', 'Porcelain'], correct: 0, explanation: 'People were making glass thousands of years before paper was invented in ancient China.' }
    ]
  }
];

const screens = Object.fromEntries([...document.querySelectorAll('[data-screen]')].map(el => [el.dataset.screen, el]));
const els = {
  level: document.querySelector('#level-name'), question: document.querySelector('#question-label'), progress: document.querySelector('.progress-track'), progressFill: document.querySelector('.progress-fill'),
  score: document.querySelector('#score-value'), streak: document.querySelector('#streak-value'), counter: document.querySelector('#level-counter'), kicker: document.querySelector('#question-kicker'), title: document.querySelector('#question-title'),
  answers: document.querySelector('#answer-list'), feedback: document.querySelector('#feedback'), continue: document.querySelector('#continue-button'),
  levelCopy: document.querySelector('#level-complete-copy'), levelScore: document.querySelector('#level-score'), nextLevel: document.querySelector('#next-level-button'), totalScore: document.querySelector('#total-score'), resultsMessage: document.querySelector('#results-message'), resultsDetail: document.querySelector('#results-detail')
};
const answerLetters = ['A', 'B', 'C', 'D'];
let levelIndex = 0, questionIndex = 0, score = 0, streak = 0, answered = false;
const totalQuestions = levels.reduce((sum, level) => sum + level.questions.length, 0);

function showScreen(name) {
  for (const [key, screen] of Object.entries(screens)) screen.hidden = key !== name;
  if (name === 'game') document.querySelector('#level-name').focus?.({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function startGame() { levelIndex = 0; questionIndex = 0; score = 0; streak = 0; showScreen('game'); renderQuestion(); }
function renderQuestion() {
  answered = false;
  const level = levels[levelIndex], item = level.questions[questionIndex];
  const correctAnswer = item.answers[item.correct];
  for (let i = item.answers.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [item.answers[i], item.answers[j]] = [item.answers[j], item.answers[i]];
  }
  item.correct = item.answers.indexOf(correctAnswer);
  els.level.textContent = level.name;
  els.question.textContent = `QUESTION ${String(questionIndex + 1).padStart(2, '0')} / 04`;
  els.progress.setAttribute('aria-valuenow', String(levelIndex * 4 + questionIndex));
  els.progressFill.style.width = `${((levelIndex * 4 + questionIndex) / totalQuestions) * 100}%`;
  els.score.textContent = score;
  els.streak.textContent = streak;
  els.counter.textContent = `LEVEL ${levelIndex + 1} OF ${levels.length}`;
  els.kicker.textContent = level.theme;
  els.title.textContent = item.q;
  els.feedback.hidden = true;
  els.feedback.className = 'feedback';
  els.continue.hidden = true;
  els.continue.textContent = '';
  els.answers.replaceChildren();
  item.answers.forEach((answer, index) => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'answer-option'; button.dataset.answer = String(index);
    button.setAttribute('aria-label', `${answerLetters[index]}: ${answer}`);
    const letter = document.createElement('span'); letter.className = 'answer-letter'; letter.setAttribute('aria-hidden', 'true'); letter.textContent = answerLetters[index];
    const copy = document.createElement('span'); copy.className = 'answer-copy'; copy.textContent = answer;
    button.append(letter, copy); button.addEventListener('click', () => chooseAnswer(index)); els.answers.append(button);
  });
  els.answers.firstElementChild?.focus({ preventScroll: true });
}
function chooseAnswer(index) {
  if (answered) return;
  answered = true;
  const item = levels[levelIndex].questions[questionIndex];
  const correct = index === item.correct;
  if (correct) { score += 100 + Math.max(0, streak) * 25; streak++; } else streak = 0;
  [...els.answers.children].forEach((button, i) => {
    button.disabled = true;
    if (i === index) button.classList.add(correct ? 'is-correct' : 'is-incorrect');
    if (!correct && i === item.correct) button.classList.add('is-reveal');
  });
  els.score.textContent = score; els.streak.textContent = streak;
  els.feedback.classList.toggle('feedback-wrong', !correct);
  const heading = document.createElement('strong'); heading.textContent = correct ? 'A little lightbulb moment! ✓' : `Not quite — the answer is ${answerLetters[item.correct]}.`;
  const explanation = document.createElement('span'); explanation.textContent = item.explanation;
  els.feedback.replaceChildren(heading, explanation); els.feedback.hidden = false;
  els.continue.textContent = questionIndex < 3 ? 'Keep going →' : levelIndex < levels.length - 1 ? 'Level complete →' : 'See my results →';
  els.continue.hidden = false; els.continue.focus({ preventScroll: true });
}
function continueGame() {
  if (!answered) return;
  if (questionIndex < 3) { questionIndex++; renderQuestion(); return; }
  if (levelIndex < levels.length - 1) {
    const next = levels[levelIndex + 1];
    els.levelCopy.textContent = `You’ve wrapped up ${levels[levelIndex].name.replace(/^Level \d+ · /, '')}. Ready for ${next.name.replace(/^Level \d+ · /, '')}?`;
    els.levelScore.textContent = score; els.nextLevel.textContent = `On to level ${levelIndex + 2} →`;
    showScreen('level'); els.nextLevel.focus({ preventScroll: true }); return;
  }
  finishGame();
}
function nextLevel() { levelIndex++; questionIndex = 0; showScreen('game'); renderQuestion(); document.querySelector('.answer-option')?.focus({ preventScroll: true }); }
function finishGame() {
  els.progress.setAttribute('aria-valuenow', String(totalQuestions)); els.progressFill.style.width = '100%';
  els.totalScore.textContent = score;
  els.resultsMessage.textContent = score === 2850 ? 'A flawless round? Someone’s been quietly collecting fun facts.' : score >= 1500 ? 'You followed your curiosity all the way to the finish. That’s pretty great.' : score >= 700 ? 'You picked up some new little facts. Your brain says thanks.' : 'Every great curious mind starts with a guess. Fancy another go?';
  els.resultsDetail.textContent = `${streak ? `${streak} in a row to finish` : 'One more round might surprise you'}  ·  12 questions explored`;
  showScreen('results'); document.querySelector('.results-screen [data-action="start"]').focus({ preventScroll: true });
}

document.addEventListener('click', event => {
  const action = event.target.closest('[data-action]')?.dataset.action;
  if (action === 'start') startGame();
  if (action === 'continue') continueGame();
  if (action === 'next-level') nextLevel();
});
document.addEventListener('keydown', event => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
  const activeScreen = Object.entries(screens).find(([, screen]) => !screen.hidden)?.[0];
  if (activeScreen === 'welcome' && event.key === 'Enter') { event.preventDefault(); startGame(); }
  else if (activeScreen === 'game' && !answered && /^[1-4]$/.test(event.key)) { event.preventDefault(); chooseAnswer(Number(event.key) - 1); }
  else if (activeScreen === 'game' && answered && event.key === 'Enter') { event.preventDefault(); continueGame(); }
  else if (activeScreen === 'level' && event.key === 'Enter') { event.preventDefault(); nextLevel(); }
  else if (activeScreen === 'results' && event.key === 'Enter') { event.preventDefault(); startGame(); }
});
