// Section heading recognition. Canonical section types and the headings that map
// to them (English plus common Spanish, French, German, Portuguese and Italian).
export const SECTION_TYPES = {
  contact: ['contact', 'contact information', 'contact info', 'contact details', 'personal information', 'personal details', 'datos personales', 'informations personnelles', 'kontakt', 'kontaktdaten', 'persönliche daten', 'contato', 'contatti', 'dados pessoais'],
  headline: ['headline', 'professional title', 'title'],
  summary: ['summary', 'professional summary', 'career summary', 'executive summary', 'profile', 'professional profile', 'about', 'about me', 'overview', 'personal statement', 'professional overview', 'summary of qualifications', 'qualifications summary', 'highlights', 'career highlights', 'perfil', 'perfil profesional', 'resumen', 'resumen profesional', 'sobre mí', 'profil', 'profil professionnel', 'résumé', 'à propos', 'kurzprofil', 'profil', 'über mich', 'resumo', 'resumo profissional', 'perfil profissional', 'profilo', 'sommario'],
  objective: ['objective', 'career objective', 'professional objective', 'job objective', 'goal', 'career goal', 'objetivo', 'objetivo profesional', 'objectif', 'objectif professionnel', 'berufsziel', 'obiettivo'],
  experience: ['experience', 'work experience', 'professional experience', 'employment', 'employment history', 'work history', 'career history', 'relevant experience', 'professional history', 'professional background', 'career', 'positions held', 'industry experience', 'technical experience', 'related experience', 'experience highlights', 'additional experience', 'other experience', 'experiencia', 'experiencia laboral', 'experiencia profesional', 'expérience', 'expérience professionnelle', 'expériences professionnelles', 'berufserfahrung', 'berufliche erfahrung', 'werdegang', 'beruflicher werdegang', 'experiência', 'experiência profissional', 'esperienza', 'esperienze lavorative', 'esperienza professionale'],
  skills: ['skills', 'technical skills', 'key skills', 'core skills', 'core competencies', 'competencies', 'skills & abilities', 'skills and abilities', 'areas of expertise', 'expertise', 'technologies', 'tech stack', 'technical proficiencies', 'proficiencies', 'tools', 'tools & technologies', 'tools and technologies', 'technical expertise', 'skill set', 'skillset', 'hard skills', 'qualifications', 'key qualifications', 'specialties', 'technical summary', 'programming languages', 'software', 'computer skills', 'it skills', 'habilidades', 'competencias', 'aptitudes', 'conocimientos', 'compétences', 'compétences techniques', 'kenntnisse', 'fähigkeiten', 'kompetenzen', 'it-kenntnisse', 'habilidades técnicas', 'competências', 'competenze', 'competenze tecniche'],
  soft_skills: ['soft skills', 'interpersonal skills', 'professional skills', 'personal skills', 'transferable skills', 'leadership skills', 'habilidades blandas', 'savoir-être', 'soziale kompetenzen'],
  education: ['education', 'academic background', 'education & training', 'education and training', 'academic history', 'academic qualifications', 'educational background', 'academics', 'qualifications & education', 'degrees', 'educación', 'formación', 'formación académica', 'estudios', 'formation', 'éducation', 'parcours académique', 'ausbildung', 'bildung', 'studium', 'bildungsweg', 'educação', 'formação', 'formação acadêmica', 'istruzione', 'formazione'],
  certifications: ['certifications', 'certification', 'certificates', 'licenses & certifications', 'licenses and certifications', 'certifications & licenses', 'certifications and licenses', 'credentials', 'professional certifications', 'accreditations', 'certificaciones', 'certifications professionnelles', 'zertifikate', 'zertifizierungen', 'certificações', 'certificazioni'],
  licenses: ['licenses', 'licensure', 'professional licenses', 'licences', 'professional licences', 'registrations'],
  projects: ['projects', 'personal projects', 'selected projects', 'key projects', 'academic projects', 'side projects', 'notable projects', 'project experience', 'technical projects', 'proyectos', 'projets', 'projekte', 'projetos', 'progetti'],
  publications: ['publications', 'selected publications', 'papers', 'articles', 'journal articles', 'conference papers', 'presentations & publications', 'publicaciones', 'publikationen', 'publicações', 'pubblicazioni'],
  research: ['research', 'research experience', 'research interests', 'research projects', 'investigación', 'recherche', 'forschung', 'pesquisa', 'ricerca'],
  patents: ['patents', 'patent', 'patents & publications'],
  awards: ['awards', 'honors', 'honours', 'awards & honors', 'awards and honors', 'honors & awards', 'achievements', 'accomplishments', 'recognition', 'awards & recognition', 'premios', 'logros', 'distinctions', 'auszeichnungen', 'prêmios', 'premi'],
  languages: ['languages', 'language skills', 'language proficiency', 'idiomas', 'langues', 'sprachen', 'sprachkenntnisse', 'línguas', 'lingue'],
  volunteer: ['volunteer', 'volunteer experience', 'volunteering', 'volunteer work', 'community involvement', 'community service', 'civic involvement', 'leadership & volunteering', 'voluntariado', 'bénévolat', 'ehrenamt', 'ehrenamtliches engagement', 'volontariato'],
  affiliations: ['affiliations', 'professional affiliations', 'memberships', 'professional memberships', 'associations', 'professional associations', 'organizations', 'professional organizations', 'mitgliedschaften'],
  portfolio: ['portfolio', 'selected work', 'work samples', 'design portfolio', 'online portfolio'],
  open_source: ['open source', 'open-source', 'open source contributions', 'open-source contributions', 'contributions', 'github'],
  military: ['military', 'military experience', 'military service', 'service history'],
  internships: ['internships', 'internship', 'internship experience', 'prácticas', 'stages', 'praktika'],
  training: ['training', 'professional development', 'continuing education', 'courses', 'coursework', 'relevant coursework', 'workshops', 'courses & training', 'training & development', 'cursos', 'formación complementaria', 'weiterbildung', 'fortbildung', 'formations', 'cursos complementares'],
  interests: ['interests', 'hobbies', 'hobbies & interests', 'personal interests', 'activities', 'extracurricular activities', 'aficiones', 'intereses', "centres d'intérêt", 'hobbys', 'interessen'],
  references: ['references', 'referees', 'references available upon request', 'referencias', 'références', 'referenzen'],
  leadership: ['leadership', 'leadership experience', 'leadership & activities'],
};

const HEADING_LOOKUP = new Map<string, string>();
for (const [type, list] of Object.entries(SECTION_TYPES)) for (const h of list) if (!HEADING_LOOKUP.has(h)) HEADING_LOOKUP.set(h, type);

export const SECTION_LABELS: Record<string, string> = {
  contact: 'Contact information', headline: 'Professional headline', summary: 'Professional summary', objective: 'Career objective', experience: 'Work experience', skills: 'Technical skills', soft_skills: 'Professional / interpersonal skills', education: 'Education', certifications: 'Certifications', licenses: 'Professional licenses', projects: 'Projects', publications: 'Publications', research: 'Research experience', patents: 'Patents', awards: 'Awards', languages: 'Languages', volunteer: 'Volunteer experience', affiliations: 'Professional affiliations', portfolio: 'Portfolio', open_source: 'Open-source contributions', military: 'Military experience', internships: 'Internships', training: 'Training & professional development', interests: 'Interests', references: 'References', leadership: 'Leadership', header: 'Document top (before first heading)', unknown: 'Unrecognized section',
};

function normHeading(s: string) {
  return s.toLowerCase().normalize('NFC').replace(/[:|•·▪■◆►\-–—_*#=]+\s*$/, '').replace(/^[\s:|•·▪■◆►\-–—_*#=0-9.)]+/, '').replace(/\s+/g, ' ').replace(/&amp;/g, '&').trim();
}

// Classify a line as a section heading. Returns {type, confidence, matched, conventional} or null.
// `style` (optional) gives layout cues: {bold, fontSize, bodyFontSize, allCaps, styleHeading}
export function classifyHeading(text: string, style: { bold?: boolean; fontSize?: number | null; bodyFontSize?: number | null; allCaps?: boolean; styleHeading?: boolean } = {}) {
  const raw = text.trim();
  if (!raw || raw.length > 60) return null;
  const n = normHeading(raw);
  if (!n || n.split(' ').length > 6) return null;
  // Letter-spaced headings: "E X P E R I E N C E"
  const despaced = /^([A-Za-z]\s){3,}[A-Za-z]$/.test(raw) ? raw.replace(/\s/g, '').toLowerCase() : null;
  const key = despaced || n;
  const allCaps = raw === raw.toUpperCase() && /[A-Z]/.test(raw);
  const styled = !!(style.styleHeading || (style.bold && raw.split(' ').length <= 5) || (style.fontSize && style.bodyFontSize && style.fontSize >= style.bodyFontSize + 1.5) || allCaps);
  let type = HEADING_LOOKUP.get(key);
  if (type) return { type, confidence: styled || /:$/.test(raw) ? 0.97 : 0.85, matched: key, conventional: true, letterSpaced: !!despaced };
  // Partial: heading containing a known heading phrase (e.g. "Selected Professional Experience")
  for (const [h, t] of HEADING_LOOKUP) {
    if (h.length >= 5 && (key.endsWith(' ' + h) || key.startsWith(h + ' ')) && key.split(' ').length <= 5 && (styled || /:$/.test(raw))) {
      return { type: t, confidence: 0.7, matched: h, conventional: false, letterSpaced: !!despaced };
    }
  }
  // Styled short line that is not a known heading -> unknown heading (lower confidence)
  if (styled && allCaps && raw.split(' ').length <= 4 && !/[@\d]/.test(raw) && !/[.,]$/.test(raw)) {
    return { type: 'unknown', confidence: 0.5, matched: null, conventional: false, letterSpaced: !!despaced };
  }
  return null;
}
