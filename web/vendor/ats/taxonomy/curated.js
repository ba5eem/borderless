// Curated concept taxonomy (hand-maintained). Format per line:
//   id | Label | type | alias;alias | flags
// flags (space separated):
//   cs            aliases are case-sensitive (label too)
//   amb           ambiguous term: needs technical context (see taxonomy/index.js)
//   ctx:a,b       having THIS concept implies contextual use of a,b (e.g. MySQL -> SQL)
//   rel:a,b       related but NOT equivalent (partial credit at most)
//   broader:a     this concept is a narrower instance of a (e.g. aws -> cloud)
//   soft          soft / interpersonal skill
//   cert:issuer   certification
//   contextual:alias;alias   surface forms that are only contextual evidence (e.g. "project manager")
// Relationships are explicit and directional; nothing is inferred from string similarity.
export const CURATED = String.raw`
# ---------- programming languages ----------
javascript|JavaScript|lang|JS;ECMAScript;ES6;ES2015;ES2017;ES2020;Vanilla JS|rel:typescript
typescript|TypeScript|lang|TS|rel:javascript ctx:javascript
java|Java|lang|Java SE;Java EE;Jakarta EE;J2EE;Core Java|rel:kotlin,scala
kotlin|Kotlin|lang||rel:java
scala|Scala|lang||rel:java
python|Python|lang|Python 3;Python3;Python 2;CPython|
c|C|lang|C language;ANSI C;C programming|cs amb rel:cpp,csharp
cpp|C++|lang|CPP;C plus plus;Modern C++;C++11;C++14;C++17;C++20|rel:c
csharp|C#|lang|C Sharp;CSharp|rel:dotnet
fsharp|F#|lang|F Sharp|rel:dotnet
go|Go|lang|Golang;Go language;Go lang|cs amb
rust|Rust|lang|Rust lang;Rustlang|cs amb
ruby|Ruby|lang||cs amb
php|PHP|lang|PHP 7;PHP 8|
swift|Swift|lang|Swift UI language|cs amb rel:objective-c
objective-c|Objective-C|lang|ObjC;Obj-C;Objective C|rel:swift
r|R|lang|R language;R programming;RStudio;R Studio|cs amb
matlab|MATLAB|lang|Matlab|
julia|Julia|lang|Julia language|cs amb
perl|Perl|lang||
bash|Bash|lang|Bash scripting;Shell scripting;shell scripts;sh;zsh|rel:powershell
powershell|PowerShell|lang|Power Shell|rel:bash
sql|SQL|lang|Structured Query Language;SQL queries;SQL query|
tsql|T-SQL|lang|TSQL;Transact-SQL|ctx:sql rel:plsql
plsql|PL/SQL|lang|PLSQL|ctx:sql rel:tsql
dart|Dart|lang||cs amb rel:flutter
elixir|Elixir|lang||cs amb rel:erlang
erlang|Erlang|lang||rel:elixir
haskell|Haskell|lang||
clojure|Clojure|lang||
lua|Lua|lang||
groovy|Groovy|lang||cs amb
cobol|COBOL|lang||
fortran|Fortran|lang|FORTRAN|
assembly|Assembly|lang|Assembly language;x86 assembly;ARM assembly;ASM|cs amb
vba|VBA|lang|Visual Basic for Applications;Excel VBA|rel:excel
visual-basic|Visual Basic|lang|VB.NET;VB|cs
solidity|Solidity|lang||
html|HTML|lang|HTML5;HTML 5|
css|CSS|lang|CSS3;CSS 3;Cascading Style Sheets|
sass|Sass|lang|SCSS|ctx:css
abap|ABAP|lang|SAP ABAP|
apex|Apex|lang|Salesforce Apex|cs amb rel:salesforce
# ---------- frameworks / libraries ----------
react|React|fw|React.js;ReactJS;React JS|cs amb ctx:javascript rel:react-native,vue,angular
react-native|React Native|fw|ReactNative|ctx:javascript rel:react,flutter
nextjs|Next.js|fw|NextJS;Next JS|ctx:react,javascript
vue|Vue.js|fw|Vue;VueJS;Vue 3;Vue 2|ctx:javascript rel:react,angular
nuxt|Nuxt.js|fw|Nuxt;NuxtJS|ctx:vue
angular|Angular|fw|Angular 2+;Angular2|ctx:typescript rel:angularjs,react,vue
angularjs|AngularJS|fw|Angular.js;Angular 1|ctx:javascript rel:angular
svelte|Svelte|fw|SvelteKit|ctx:javascript
jquery|jQuery|fw||ctx:javascript
redux|Redux|fw|Redux Toolkit|ctx:react
nodejs|Node.js|platform|Node;NodeJS;Node JS|cs ctx:javascript
express|Express.js|fw|ExpressJS;Express JS|ctx:nodejs
nestjs|NestJS|fw|Nest.js|ctx:nodejs,typescript
deno|Deno|platform||ctx:javascript
django|Django|fw|Django REST Framework;DRF|ctx:python rel:flask,fastapi
flask|Flask|fw||ctx:python rel:django,fastapi
fastapi|FastAPI|fw|Fast API|ctx:python rel:flask,django
spring|Spring|fw|Spring Framework;Spring MVC|cs amb ctx:java rel:spring-boot
spring-boot|Spring Boot|fw|SpringBoot|ctx:java,spring
hibernate|Hibernate|fw||ctx:java
rails|Ruby on Rails|fw|Rails;RoR|cs ctx:ruby
laravel|Laravel|fw||ctx:php
symfony|Symfony|fw||ctx:php
dotnet|.NET|platform|dotnet;.NET Core;.NET Framework;.NET 6;.NET 7;.NET 8;ASP.NET;ASP.NET Core|rel:csharp
flutter|Flutter|fw||ctx:dart rel:react-native
android|Android|platform|Android SDK;Android development|rel:ios
ios|iOS|platform|iOS development;iOS SDK|cs rel:android
swiftui|SwiftUI|fw|Swift UI|ctx:swift
jetpack-compose|Jetpack Compose|fw||ctx:kotlin,android
tailwind|Tailwind CSS|fw|Tailwind;TailwindCSS|ctx:css
bootstrap|Bootstrap|fw||cs amb ctx:css
graphql|GraphQL|method|Graph QL;Apollo GraphQL|rel:rest-api
rest-api|REST APIs|method|REST;RESTful;RESTful API;RESTful APIs;REST API;RESTful services;RESTful web services;REST services|rel:graphql,grpc
grpc|gRPC|method||rel:rest-api
soap|SOAP|method|SOAP web services|cs
websockets|WebSockets|method|WebSocket;Socket.IO|
jest|Jest|tool||cs ctx:javascript rel:mocha,cypress
mocha|Mocha|tool||cs amb ctx:javascript rel:jest
cypress|Cypress|tool||rel:playwright,selenium
playwright|Playwright|tool||rel:cypress,selenium
selenium|Selenium|tool|Selenium WebDriver|rel:playwright,cypress
pytest|pytest|tool|PyTest|ctx:python
junit|JUnit|tool||ctx:java
webpack|Webpack|tool||rel:vite
vite|Vite|tool||rel:webpack
babel|Babel|tool||cs amb
storybook|Storybook|tool||
pandas|pandas|data|Pandas|ctx:python
numpy|NumPy|data|Numpy|ctx:python
scikit-learn|scikit-learn|data|sklearn;Scikit Learn|ctx:python broader:machine-learning
tensorflow|TensorFlow|data|Tensor Flow|broader:deep-learning rel:pytorch
pytorch|PyTorch|data||broader:deep-learning rel:tensorflow
keras|Keras|data||rel:tensorflow
spark|Apache Spark|data|Spark;PySpark;Spark SQL|cs amb rel:hadoop
hadoop|Hadoop|data|Apache Hadoop;HDFS;MapReduce|rel:spark
kafka|Apache Kafka|data|Kafka;Kafka Streams|cs rel:rabbitmq
rabbitmq|RabbitMQ|tool|Rabbit MQ|rel:kafka
airflow|Apache Airflow|data|Airflow|rel:dbt
dbt|dbt|data|data build tool|cs amb rel:airflow
# ---------- databases ----------
postgresql|PostgreSQL|db|Postgres;Postgre;PSQL;Postgres SQL|ctx:sql rel:mysql
mysql|MySQL|db|My SQL;MariaDB|ctx:sql rel:postgresql
sql-server|Microsoft SQL Server|db|SQL Server;MSSQL;MS SQL;MS SQL Server|ctx:sql rel:postgresql,mysql
oracle-db|Oracle Database|db|Oracle DB;Oracle 19c;Oracle 12c;Oracle SQL|ctx:sql
sqlite|SQLite|db||ctx:sql
mongodb|MongoDB|db|Mongo;Mongo DB|rel:dynamodb,couchdb
redis|Redis|db||rel:memcached
memcached|Memcached|db||rel:redis
cassandra|Apache Cassandra|db|Cassandra|cs
dynamodb|Amazon DynamoDB|db|DynamoDB;Dynamo DB|broader:aws rel:mongodb
elasticsearch|Elasticsearch|db|Elastic Search;OpenSearch;ELK;ELK stack|
couchdb|CouchDB|db||
neo4j|Neo4j|db|Cypher|
snowflake|Snowflake|db||cs amb rel:bigquery,redshift
bigquery|Google BigQuery|db|BigQuery;Big Query|broader:gcp rel:snowflake,redshift
redshift|Amazon Redshift|db|Redshift|broader:aws rel:snowflake,bigquery
databricks|Databricks|data||rel:spark
firebase|Firebase|platform|Firestore|broader:gcp
supabase|Supabase|platform||ctx:postgresql
nosql|NoSQL|db|No SQL;non-relational databases|
relational-databases|Relational databases|db|RDBMS;relational database;relational database management systems|
# ---------- cloud / infrastructure ----------
cloud|Cloud computing|platform|cloud platforms;cloud infrastructure;public cloud;cloud services;cloud-native|
aws|AWS|cloud|Amazon Web Services;Amazon AWS|broader:cloud rel:azure,gcp
azure|Microsoft Azure|cloud|Azure;MS Azure|cs broader:cloud rel:aws,gcp
gcp|Google Cloud Platform|cloud|GCP;Google Cloud|broader:cloud rel:aws,azure
aws-lambda|AWS Lambda|cloud|Lambda functions|broader:aws,serverless
aws-s3|Amazon S3|cloud|S3;AWS S3|cs broader:aws
aws-ec2|Amazon EC2|cloud|EC2;AWS EC2|broader:aws
aws-ecs|Amazon ECS|cloud|ECS;AWS ECS;Fargate|cs broader:aws
aws-eks|Amazon EKS|cloud|EKS;AWS EKS|broader:aws,kubernetes
cloudformation|AWS CloudFormation|cloud|CloudFormation|broader:aws,iac rel:terraform
serverless|Serverless|method|serverless architecture;Serverless Framework|
heroku|Heroku|cloud||
vercel|Vercel|cloud||
netlify|Netlify|cloud||
digitalocean|DigitalOcean|cloud|Digital Ocean|
docker|Docker|tool|Dockerfile;Docker Compose;containers;containerization;containerized|rel:kubernetes,podman
podman|Podman|tool||rel:docker
kubernetes|Kubernetes|tool|K8s;k8s;Kube;kubectl;Helm charts|rel:docker,openshift
helm|Helm|tool||cs amb ctx:kubernetes
openshift|OpenShift|platform|Red Hat OpenShift|ctx:kubernetes
terraform|Terraform|tool|HashiCorp Terraform;HCL|broader:iac rel:cloudformation,pulumi
pulumi|Pulumi|tool||broader:iac rel:terraform
ansible|Ansible|tool||rel:chef,puppet
chef|Chef|tool||cs amb rel:ansible,puppet
puppet|Puppet|tool||cs amb rel:ansible,chef
iac|Infrastructure as Code|method|IaC;infrastructure-as-code|
cicd|CI/CD|method|continuous integration and delivery;continuous integration and deployment;continuous integration/continuous delivery;continuous integration/continuous deployment;CI CD;CICD;continuous delivery;continuous deployment;continuous integration;build pipelines;deployment pipelines|
jenkins|Jenkins|tool||ctx:cicd rel:github-actions,gitlab-ci
github-actions|GitHub Actions|tool||ctx:cicd rel:jenkins,gitlab-ci
gitlab-ci|GitLab CI|tool|GitLab CI/CD|ctx:cicd rel:jenkins,github-actions
circleci|CircleCI|tool|Circle CI|ctx:cicd
argocd|Argo CD|tool|ArgoCD|ctx:cicd,kubernetes
git|Git|tool|GitHub;GitLab;Bitbucket;version control;source control|cs
linux|Linux|os|Ubuntu;Debian;CentOS;RHEL;Red Hat Enterprise Linux;Unix;Linux administration|
windows-server|Windows Server|os|Windows Server 2019;Windows Server 2022|
nginx|NGINX|tool|Nginx|
apache-http|Apache HTTP Server|tool|Apache httpd|
prometheus|Prometheus|tool||rel:grafana,datadog
grafana|Grafana|tool||rel:prometheus
datadog|Datadog|tool|DataDog|rel:new-relic,prometheus
new-relic|New Relic|tool|NewRelic|rel:datadog
splunk|Splunk|tool||rel:siem,elasticsearch
observability|Observability|method|monitoring and alerting;monitoring;logging and monitoring|
microservices|Microservices|method|microservice architecture;micro-services;microservice|rel:distributed-systems
distributed-systems|Distributed systems|method|distributed computing|
system-design|System design|method|systems design;software architecture;architecture design|
event-driven|Event-driven architecture|method|event-driven;event sourcing;CQRS|
oop|Object-oriented programming|method|OOP;object oriented programming;object-oriented design;OOD|
functional-programming|Functional programming|method|FP;functional programming paradigms|
design-patterns|Design patterns|method|software design patterns|
dsa|Data structures and algorithms|method|data structures;algorithms;DSA|
tdd|Test-driven development|method|TDD;test driven development|rel:bdd
bdd|Behavior-driven development|method|BDD;behaviour-driven development;Cucumber|rel:tdd
ddd|Domain-driven design|method|DDD|cs
unit-testing|Unit testing|method|unit tests;automated tests;automated testing;test automation|
code-review|Code review|method|code reviews;peer code review|
performance-optimization|Performance optimization|method|performance tuning;performance improvements;profiling|
security-best-practices|Secure coding|security|secure coding practices;application security;AppSec|
sre|Site reliability engineering|method|SRE;site reliability|cs
devops|DevOps|method|Dev Ops|
mlops|MLOps|method|ML Ops|rel:devops
agile|Agile|method|Agile methodologies;Agile methodology;Agile development;Agile/Scrum|rel:scrum,kanban
scrum|Scrum|method|Scrum methodology|broader:agile rel:kanban
kanban|Kanban|method||broader:agile rel:scrum
safe|SAFe|method|Scaled Agile Framework|cs broader:agile
waterfall|Waterfall|method|waterfall methodology|cs amb
lean|Lean|method|Lean methodology;Lean principles|cs amb rel:six-sigma
six-sigma|Six Sigma|method|Lean Six Sigma;DMAIC|rel:lean
jira|Jira|tool|JIRA;Atlassian Jira|
confluence|Confluence|tool|Atlassian Confluence|
figma|Figma|design|FigJam|rel:sketch,adobe-xd
sketch|Sketch|design||cs amb rel:figma
adobe-xd|Adobe XD|design|XD|cs rel:figma
photoshop|Adobe Photoshop|design|Photoshop|
illustrator|Adobe Illustrator|design|Illustrator|cs amb
indesign|Adobe InDesign|design|InDesign|
after-effects|Adobe After Effects|design|After Effects|
premiere|Adobe Premiere Pro|design|Premiere Pro;Premiere|cs
adobe-cc|Adobe Creative Suite|design|Adobe Creative Cloud;Creative Suite|
# ---------- data / analytics / ml (skills as keywords) ----------
data-analysis|Data analysis|data|data analytics;analyzing data;analyze data;data analyst work|contextual:data analyst
data-visualization|Data visualization|data|data viz;data visualisation;visualizations|contextual:dashboards;dashboarding;reporting dashboards
tableau|Tableau|data||rel:power-bi,looker
power-bi|Power BI|data|PowerBI;Microsoft Power BI|rel:tableau,looker
looker|Looker|data|LookML;Looker Studio;Google Data Studio|rel:tableau,power-bi
excel|Microsoft Excel|office|Excel;MS Excel;Excel spreadsheets;pivot tables;VLOOKUP;XLOOKUP;Google Sheets;spreadsheets|cs amb
statistics|Statistics|data|statistical analysis;statistical modeling;statistical methods|
ab-testing|A/B testing|data|A/B tests;split testing;experimentation;controlled experiments|
etl|ETL|data|ELT;ETL pipelines;data pipelines;data pipeline|
data-warehousing|Data warehousing|data|data warehouse;data warehouses;dimensional modeling;star schema|
data-modeling|Data modeling|data|data models;database design;schema design|
data-engineering|Data engineering|data||contextual:data engineer
machine-learning|Machine learning|data|ML;machine-learning models;predictive modeling;supervised learning;unsupervised learning|cs
deep-learning|Deep learning|data|neural networks|broader:machine-learning
nlp-skill|Natural language processing|data|NLP;text mining;computational linguistics|cs broader:machine-learning
computer-vision|Computer vision|data|image recognition;OpenCV|broader:machine-learning
llm-skill|Large language models|data|LLMs;LLM;prompt engineering;generative AI;GenAI|cs broader:machine-learning
data-science|Data science|data||contextual:data scientist
big-data|Big data|data||
spss|SPSS|data|IBM SPSS|
sas|SAS|data|SAS programming;SAS Enterprise Guide|cs
stata|Stata|data||cs
jupyter|Jupyter|tool|Jupyter Notebook;JupyterLab;notebooks|
google-analytics|Google Analytics|data|GA4;Universal Analytics|
# ---------- security ----------
cybersecurity|Cybersecurity|security|cyber security;information security;InfoSec;IT security|
network-security|Network security|security|firewalls;firewall management;IDS/IPS;intrusion detection|broader:cybersecurity
siem|SIEM|security|security information and event management;QRadar;Microsoft Sentinel;Azure Sentinel|broader:cybersecurity rel:splunk
incident-response|Incident response|security|IR;incident handling;incident management|cs
pentest|Penetration testing|security|pen testing;pentesting;ethical hacking;red team;red teaming|broader:cybersecurity
vuln-mgmt|Vulnerability management|security|vulnerability scanning;vulnerability assessment;Nessus;Qualys|broader:cybersecurity
threat-modeling|Threat modeling|security|threat modelling;STRIDE|broader:cybersecurity
iam|Identity and access management|security|IAM;access management;SSO;single sign-on;Okta;Active Directory;Azure AD;Entra ID;LDAP|cs
zero-trust|Zero trust|security|zero trust architecture|
encryption|Encryption|security|cryptography;PKI;TLS;SSL|
owasp|OWASP|security|OWASP Top 10|broader:security-best-practices
soc|Security operations|security|SOC;security operations center|cs
forensics|Digital forensics|security|forensic analysis;DFIR|
malware-analysis|Malware analysis|security|reverse engineering|
burp|Burp Suite|security|BurpSuite|ctx:pentest
wireshark|Wireshark|security||
# ---------- compliance / regulatory ----------
gdpr|GDPR|compliance|General Data Protection Regulation|
hipaa|HIPAA|compliance|Health Insurance Portability and Accountability Act|
pci-dss|PCI DSS|compliance|PCI;PCI-DSS;PCI compliance|cs
soc2|SOC 2|compliance|SOC2;SOC 2 Type II;SOC II|
iso27001|ISO 27001|compliance|ISO/IEC 27001;ISO27001|
nist|NIST|compliance|NIST CSF;NIST 800-53;NIST Cybersecurity Framework;NIST SP 800-171|
fedramp|FedRAMP|compliance||
cmmc|CMMC|compliance||
sox|SOX|compliance|Sarbanes-Oxley;SOX compliance;Sarbanes Oxley|cs
iso9001|ISO 9001|compliance|ISO9001|
gmp|GMP|compliance|Good Manufacturing Practice;cGMP|cs
osha|OSHA|compliance|OSHA 10;OSHA 30;OSHA regulations|
wcag|WCAG|compliance|accessibility standards;Section 508;ADA compliance;WCAG 2.1;WCAG 2.2;web accessibility|
gaap|GAAP|finance|US GAAP;Generally Accepted Accounting Principles|rel:ifrs
ifrs|IFRS|finance|International Financial Reporting Standards|rel:gaap
aml-kyc|AML/KYC|compliance|AML;KYC;anti-money laundering;know your customer|cs
# ---------- business / product / marketing / sales ----------
project-management|Project management|method|managing projects;project planning;project delivery|contextual:project manager;project lead;project coordinator
program-management|Program management|method|programme management|contextual:program manager
product-management|Product management|method|product strategy;product roadmap;roadmapping|contextual:product manager;product owner
stakeholder-management|Stakeholder management|soft|stakeholder engagement;managing stakeholders;stakeholder communication|soft
risk-management|Risk management|method|risk assessment;risk mitigation;risk analysis|
change-management|Change management|method|organizational change|
vendor-management|Vendor management|method|supplier management;vendor relations|
budgeting|Budgeting|finance|budget management;budget planning;managed budgets|
forecasting|Forecasting|finance|financial forecasting;demand forecasting;sales forecasting|
financial-modeling|Financial modeling|finance|financial models;DCF;valuation models|
fpa|FP&A|finance|financial planning and analysis;FP and A|
accounting|Accounting|finance|bookkeeping;general ledger;GL;journal entries;month-end close;financial statements|
accounts-payable|Accounts payable|finance|AP;A/P|cs
accounts-receivable|Accounts receivable|finance|AR;A/R;collections|cs
reconciliation|Account reconciliation|finance|reconciliations;bank reconciliations|
auditing|Auditing|finance|internal audit;external audit;audits;audit|
tax|Tax preparation|finance|tax compliance;tax returns|
payroll|Payroll|finance|payroll processing|
quickbooks|QuickBooks|finance|QuickBooks Online;QBO|
netsuite|NetSuite|finance|Oracle NetSuite|
sap|SAP|platform|SAP ERP;SAP S/4HANA;S/4HANA;SAP HANA|cs
erp|ERP systems|platform|ERP;enterprise resource planning|cs
salesforce|Salesforce|platform|SFDC;Salesforce CRM;Sales Cloud;Service Cloud|rel:hubspot
hubspot|HubSpot|platform|Hubspot CRM|rel:salesforce
crm|CRM|platform|customer relationship management;CRM software|
seo|SEO|marketing|search engine optimization;search engine optimisation|rel:sem
sem|SEM|marketing|search engine marketing;PPC;pay-per-click;Google Ads;paid search;AdWords|cs rel:seo
content-marketing|Content marketing|marketing|content strategy;content creation|
email-marketing|Email marketing|marketing|email campaigns;Mailchimp;Klaviyo;marketing automation|
social-media-marketing|Social media marketing|marketing|social media management;social media strategy;community management|
digital-marketing|Digital marketing|marketing|online marketing;performance marketing;growth marketing|
copywriting|Copywriting|marketing|copy writing;marketing copy|
brand-management|Brand management|marketing|branding;brand strategy|
market-research|Market research|marketing|competitive analysis;market analysis|
lead-generation|Lead generation|sales|lead gen;prospecting;pipeline generation|
account-management|Account management|sales|key account management;client management|contextual:account manager;account executive
b2b-sales|B2B sales|sales|business-to-business sales;enterprise sales;SaaS sales;solution selling;consultative selling|
cold-calling|Cold calling|sales|outbound calls;cold outreach|
negotiation|Negotiation|soft|negotiating;contract negotiation|soft
customer-success|Customer success|sales|customer retention;client success;onboarding customers|
customer-service|Customer service|soft|customer support;client service;customer care|soft
supply-chain|Supply chain management|ops|supply chain;SCM|
logistics|Logistics|ops|shipping and receiving;transportation management|
inventory-management|Inventory management|ops|inventory control;stock management|
procurement|Procurement|ops|purchasing;sourcing;strategic sourcing|
operations-management|Operations management|ops|business operations;process improvement;operational efficiency|
qa|Quality assurance|method|QA;software testing;manual testing;test cases;test plans|cs
quality-control|Quality control|ops|QC;inspection|cs
technical-writing|Technical writing|method|documentation;technical documentation;API documentation|
ux-research|UX research|design|user research;usability testing;user interviews;user testing|
ui-design|UI design|design|user interface design;visual design;interface design|rel:ux-design
ux-design|UX design|design|user experience design;UX/UI;UI/UX;interaction design|rel:ui-design
wireframing|Wireframing|design|wireframes;prototyping;prototypes;mockups|
responsive-design|Responsive design|design|responsive web design;mobile-first design|
design-systems|Design systems|design|design system;component libraries;component library|
graphic-design|Graphic design|design|visual communication;layout design|
# ---------- office / general ----------
microsoft-office|Microsoft Office|office|MS Office;Microsoft 365;Office 365;O365;Microsoft Office Suite|
word|Microsoft Word|office|MS Word|
powerpoint|Microsoft PowerPoint|office|PowerPoint;MS PowerPoint;Google Slides;Keynote|
outlook|Microsoft Outlook|office|MS Outlook;Outlook|cs amb
google-workspace|Google Workspace|office|G Suite;GSuite;Google Docs;Google Drive|
slack|Slack|tool||cs amb
# ---------- healthcare ----------
patient-care|Patient care|health|direct patient care;patient assessment;bedside care|
ehr|Electronic health records|health|EHR;EMR;electronic medical records;=Epic;Epic Systems;Epic EHR;Cerner;Meditech;athenahealth|
medication-administration|Medication administration|health|administering medications;med pass|
triage|Triage|health||
phlebotomy|Phlebotomy|health|venipuncture;blood draws|
vital-signs|Vital signs|health|vitals monitoring|
infection-control|Infection control|health|infection prevention;sterile technique;aseptic technique|
medical-terminology|Medical terminology|health||
medical-coding|Medical coding|health|ICD-10;CPT coding;medical billing|
clinical-research|Clinical research|health|clinical trials;GCP compliance;IRB|
nursing|Nursing|health|registered nursing;nursing care|
# ---------- education / research ----------
curriculum-development|Curriculum development|education|curriculum design;instructional design;course design;lesson planning;lesson plans|
classroom-management|Classroom management|education|behavior management|
differentiated-instruction|Differentiated instruction|education|differentiation;individualized instruction;IEP;IEPs|
student-assessment|Student assessment|education|formative assessment;summative assessment;grading|
lms|Learning management systems|education|LMS;=Canvas LMS;Moodle;=Blackboard;Google Classroom;Canvas Instructure|
tutoring|Tutoring|education|tutored;mentoring students|
grant-writing|Grant writing|research|grant proposals;grant applications;funding proposals|
research-design|Research design|research|experimental design;study design;research methods;research methodology|
qualitative-research|Qualitative research|research|qualitative analysis;thematic analysis;ethnography;NVivo|
quantitative-research|Quantitative research|research|quantitative analysis;quantitative methods|
literature-review|Literature review|research|systematic review;meta-analysis|
peer-review|Peer review|research|peer reviewer;manuscript review|
latex|LaTeX|tool|LaTex;Overleaf|
# ---------- trades / manufacturing / construction ----------
autocad|AutoCAD|design|Auto CAD;AutoCAD Civil 3D|rel:solidworks,revit
solidworks|SolidWorks|design|Solid Works|rel:autocad
revit|Revit|design|Autodesk Revit;BIM|rel:autocad
cad|CAD|design|computer-aided design;CAD software;CAD drafting|cs
blueprint-reading|Blueprint reading|trades|reading blueprints;schematics;technical drawings|
welding|Welding|trades|MIG welding;TIG welding;stick welding;arc welding|
hvac|HVAC|trades|heating ventilation and air conditioning;HVAC/R|
electrical|Electrical systems|trades|electrical wiring;wiring;NEC;National Electrical Code|
plc|PLC programming|trades|PLC;PLCs;programmable logic controllers;Allen-Bradley;ladder logic|cs
cnc|CNC machining|trades|CNC;CNC programming;G-code|cs
lean-manufacturing|Lean manufacturing|ops|5S;Kaizen;continuous improvement;value stream mapping|
forklift|Forklift operation|trades|forklift certified;forklift operator|
construction-management|Construction management|trades|site management;construction project management|
estimating|Cost estimating|trades|estimating;quantity takeoff;takeoffs|
safety-compliance|Workplace safety|trades|safety compliance;safety protocols;job site safety|
# ---------- soft skills ----------
communication|Communication|soft|communication skills;written communication;verbal communication;written and verbal communication;oral communication;communicating|soft
leadership|Leadership|soft|leadership skills;led teams;team leadership;people leadership|soft contextual:team lead;tech lead
teamwork|Teamwork|soft|collaboration;collaborative;team player;cross-functional collaboration;cross-functional teams;working in teams|soft
problem-solving|Problem solving|soft|problem-solving skills;troubleshooting;solving problems;analytical problem solving|soft
critical-thinking|Critical thinking|soft|analytical thinking;analytical skills|soft
time-management|Time management|soft|prioritization;managing priorities;meeting deadlines|soft
adaptability|Adaptability|soft|flexibility;adaptable;fast-paced environment|soft
attention-to-detail|Attention to detail|soft|detail-oriented;detail oriented;meticulous|soft
mentoring|Mentoring|soft|mentorship;coaching;mentored|soft
presentation|Presentation skills|soft|public speaking;presenting;presentations|soft
conflict-resolution|Conflict resolution|soft|conflict management|soft
decision-making|Decision making|soft|decision-making|soft
creativity|Creativity|soft|creative thinking;innovative thinking|soft
organization-skills|Organizational skills|soft|organizational;organized;organization skills|soft
interpersonal|Interpersonal skills|soft|relationship building;people skills|soft
self-motivation|Self-motivation|soft|self-starter;self-motivated;self-directed;autonomous;independently|soft
ownership|Ownership|soft|accountability;end-to-end ownership|soft
customer-focus|Customer focus|soft|customer-centric;customer obsession;customer-first|soft
written-english|Written English|soft|excellent written English;written English skills|soft
remote-work|Remote collaboration|soft|asynchronous communication;async communication;remote work;distributed teams;remote-first|soft
`;

// Certifications: id | Label | issuer | aliases | broader
export const CERTS = String.raw`
aws-cert|AWS Certification|Amazon Web Services|AWS Certified;AWS certification;AWS certifications|
aws-saa|AWS Certified Solutions Architect – Associate|Amazon Web Services|AWS Solutions Architect Associate;AWS Certified Solutions Architect;AWS SAA;SAA-C03;AWS Solutions Architect|aws-cert
aws-sap|AWS Certified Solutions Architect – Professional|Amazon Web Services|AWS Solutions Architect Professional;SAP-C02|aws-cert
aws-dva|AWS Certified Developer – Associate|Amazon Web Services|AWS Developer Associate;AWS Certified Developer;DVA-C02|aws-cert
aws-soa|AWS Certified SysOps Administrator|Amazon Web Services|AWS SysOps Administrator;SOA-C02|aws-cert
aws-dop|AWS Certified DevOps Engineer – Professional|Amazon Web Services|AWS DevOps Engineer Professional|aws-cert
aws-ccp|AWS Certified Cloud Practitioner|Amazon Web Services|AWS Cloud Practitioner;CLF-C02|aws-cert
aws-security|AWS Certified Security – Specialty|Amazon Web Services|AWS Security Specialty|aws-cert
az-900|Microsoft Certified: Azure Fundamentals|Microsoft|AZ-900;Azure Fundamentals|azure-cert
az-104|Microsoft Certified: Azure Administrator Associate|Microsoft|AZ-104;Azure Administrator|azure-cert
az-204|Microsoft Certified: Azure Developer Associate|Microsoft|AZ-204;Azure Developer Associate|azure-cert
az-305|Microsoft Certified: Azure Solutions Architect Expert|Microsoft|AZ-305;Azure Solutions Architect|azure-cert
azure-cert|Microsoft Azure Certification|Microsoft|Azure certification;Azure certified|
gcp-pca|Google Cloud Professional Cloud Architect|Google Cloud|Professional Cloud Architect;GCP Cloud Architect|gcp-cert
gcp-ace|Google Cloud Associate Cloud Engineer|Google Cloud|Associate Cloud Engineer|gcp-cert
gcp-pde|Google Cloud Professional Data Engineer|Google Cloud|Professional Data Engineer|gcp-cert
gcp-cert|Google Cloud Certification|Google Cloud|GCP certification;Google Cloud certified|
cka|Certified Kubernetes Administrator|CNCF / Linux Foundation|CKA|
ckad|Certified Kubernetes Application Developer|CNCF / Linux Foundation|CKAD|
cks|Certified Kubernetes Security Specialist|CNCF / Linux Foundation|CKS|
terraform-assoc|HashiCorp Certified: Terraform Associate|HashiCorp|Terraform Associate|
cissp|CISSP|ISC2|Certified Information Systems Security Professional|
cism|CISM|ISACA|Certified Information Security Manager|
cisa|CISA|ISACA|Certified Information Systems Auditor|
security-plus|CompTIA Security+|CompTIA|Security+;Security Plus;Sec+|
network-plus|CompTIA Network+|CompTIA|Network+;Network Plus|
a-plus|CompTIA A+|CompTIA|CompTIA A Plus|
linux-plus|CompTIA Linux+|CompTIA|Linux+|
cysa|CompTIA CySA+|CompTIA|CySA+|
ceh|Certified Ethical Hacker|EC-Council|CEH|
oscp|OSCP|OffSec|Offensive Security Certified Professional|
ccna|CCNA|Cisco|Cisco Certified Network Associate|
ccnp|CCNP|Cisco|Cisco Certified Network Professional|
rhcsa|RHCSA|Red Hat|Red Hat Certified System Administrator|
rhce|RHCE|Red Hat|Red Hat Certified Engineer|
ocp-java|Oracle Certified Professional: Java SE Developer|Oracle|OCP Java;Oracle Certified Java Programmer;OCPJP|
pmp|PMP|PMI|Project Management Professional|
capm|CAPM|PMI|Certified Associate in Project Management|
prince2|PRINCE2|AXELOS / PeopleCert|PRINCE2 Practitioner;PRINCE2 Foundation|
csm|Certified ScrumMaster|Scrum Alliance|CSM;Certified Scrum Master|
psm|Professional Scrum Master|Scrum.org|PSM;PSM I;PSM II|
cspo|Certified Scrum Product Owner|Scrum Alliance|CSPO|
safe-agilist|SAFe Agilist|Scaled Agile|SAFe Agilist certification;SA certification|
itil|ITIL Foundation|AXELOS / PeopleCert|ITIL;ITIL v4;ITIL 4|
six-sigma-gb|Lean Six Sigma Green Belt|Various|Six Sigma Green Belt;Green Belt|
six-sigma-bb|Lean Six Sigma Black Belt|Various|Six Sigma Black Belt;Black Belt|
cpa|CPA|State boards of accountancy|Certified Public Accountant|
cfa|CFA|CFA Institute|Chartered Financial Analyst;CFA charterholder|
cma|CMA|IMA|Certified Management Accountant|
frm|FRM|GARP|Financial Risk Manager|
acca|ACCA|ACCA|Association of Chartered Certified Accountants|
cia|CIA|IIA|Certified Internal Auditor|
series-7|FINRA Series 7|FINRA|Series 7|
series-63|FINRA Series 63|NASAA / FINRA|Series 63|
shrm-cp|SHRM-CP|SHRM|SHRM Certified Professional|
phr|PHR|HRCI|Professional in Human Resources|
rn|Registered Nurse (RN)|State boards of nursing|RN;registered nurse;RN license;NCLEX-RN|
lpn|Licensed Practical Nurse|State boards of nursing|LPN;LVN;NCLEX-PN|
bls|BLS certification|American Heart Association / Red Cross|BLS;Basic Life Support;CPR certification;CPR|
acls|ACLS|American Heart Association|Advanced Cardiovascular Life Support|
pals|PALS|American Heart Association|Pediatric Advanced Life Support|
cna|Certified Nursing Assistant|State registries|CNA|
cdl|Commercial Driver's License|State DMVs|CDL;CDL Class A;CDL-A;Class A CDL|
pe-license|Professional Engineer (PE)|State licensing boards|PE license;licensed Professional Engineer;P.E.|
fe-eit|FE / EIT|NCEES|Engineer in Training;EIT;FE exam|
leed-ap|LEED AP|USGBC|LEED Accredited Professional;LEED Green Associate|
teaching-license|Teaching license|State education departments|teaching certificate;teacher certification;state teaching license;QTS|
google-analytics-cert|Google Analytics Certification|Google|GA certification;Google Analytics Individual Qualification;GAIQ|
hubspot-cert|HubSpot Certification|HubSpot|HubSpot Inbound Marketing certification;HubSpot certified|
salesforce-admin|Salesforce Certified Administrator|Salesforce|Salesforce Administrator;Salesforce Admin|
`;

// Human languages
export const HUMAN_LANGUAGES = ['English', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Dutch', 'Russian', 'Ukrainian', 'Polish', 'Czech', 'Romanian', 'Hungarian', 'Greek', 'Turkish', 'Arabic', 'Hebrew', 'Persian', 'Farsi', 'Hindi', 'Urdu', 'Bengali', 'Punjabi', 'Tamil', 'Telugu', 'Marathi', 'Gujarati', 'Mandarin', 'Cantonese', 'Chinese', 'Japanese', 'Korean', 'Vietnamese', 'Thai', 'Indonesian', 'Malay', 'Tagalog', 'Filipino', 'Cebuano', 'Swahili', 'Swedish', 'Norwegian', 'Danish', 'Finnish', 'Amharic', 'Yoruba', 'Igbo', 'Hausa', 'Zulu', 'Afrikaans', 'Catalan', 'Basque', 'Serbian', 'Croatian', 'Bulgarian', 'Slovak', 'Lithuanian', 'Latvian', 'Estonian', 'American Sign Language'];
