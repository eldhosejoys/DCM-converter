import { useState, useRef, useMemo } from "react";
import * as dcmjs from "dcmjs";
import { 
  FileJson, 
  UploadCloud, 
  Copy, 
  Download, 
  Check, 
  Trash2, 
  FileWarning, 
  Dna,
  Terminal,
  Activity,
  Search,
  X
} from "lucide-react";
import { clsx } from "clsx";
import { twMerge } from "tailwind-merge";

function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export default function App() {
  const [filesData, setFilesData] = useState([]);
  const [selectedFileIndex, setSelectedFileIndex] = useState(-1);
  const [isNaturalized, setIsNaturalized] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [showFullJson, setShowFullJson] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef(null);
  const folderInputRef = useRef(null);

  // Performance thresholds (in characters)
  const TRUNCATION_THRESHOLD = 300000; // ~300KB
  const PREVIEW_LENGTH = 50000; // ~50KB

  // Deep filter JSON based on search term (both keys and values)
  const filterJson = (obj, term) => {
    if (!term) return obj;
    const t = term.toLowerCase();
    
    if (Array.isArray(obj)) {
      const filtered = obj.map(item => filterJson(item, term)).filter(v => v !== undefined);
      return filtered.length > 0 ? filtered : undefined;
    }
    
    if (typeof obj === 'object' && obj !== null) {
      const result = {};
      let matches = false;
      
      Object.entries(obj).forEach(([key, value]) => {
        const filteredValue = filterJson(value, term);
        const keyMatch = key.toLowerCase().includes(t);
        const valMatch = typeof value !== 'object' && String(value).toLowerCase().includes(t);
        
        if (keyMatch || valMatch || filteredValue !== undefined) {
          result[key] = filteredValue !== undefined ? filteredValue : value;
          matches = true;
        }
      });
      return matches ? result : undefined;
    }
    
    return String(obj).toLowerCase().includes(t) ? obj : undefined;
  };

  const processFile = async (file) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const arrayBuffer = e.target.result;
          const dicomDict = dcmjs.data.DicomMessage.readFile(arrayBuffer);
          const naturalized = dcmjs.data.DicomMetaDictionary.naturalizeDataset(dicomDict.dict);
          
          resolve({
            name: file.webkitRelativePath || file.name,
            raw: dicomDict.dict,
            naturalized: naturalized,
            studyUid: naturalized.StudyInstanceUID,
            seriesUid: naturalized.SeriesInstanceUID,
            instanceUid: naturalized.SOPInstanceUID
          });
        } catch (err) {
          console.error("DICOM processing failed:", file.name, err);
          resolve({ name: file.name, error: "Failed to parse DICOM" });
        }
      };
      reader.onerror = () => resolve({ name: file.name, error: "Read failed" });
      reader.readAsArrayBuffer(file);
    });
  };

  const handleFileUploads = async (files) => {
    setIsProcessing(true);
    const results = [];
    for (const file of Array.from(files)) {
      // Process all selected files regardless of extension
      // dcmjs will handle validation via its preamble check
      const result = await processFile(file);
      results.push(result);
    }
    
    setFilesData(prev => [...prev, ...results]);
    if (selectedFileIndex === -1 && results.length > 0) {
      setSelectedFileIndex(filesData.length);
    }
    setIsProcessing(false);
  };

  const selectedData = selectedFileIndex >= 0 ? filesData[selectedFileIndex] : null;

  const rawJson = useMemo(() => {
    if (!selectedData) return "";
    if (selectedData.error) return `Error: ${selectedData.error}`;
    
    const baseObj = isNaturalized ? selectedData.naturalized : selectedData.raw;
    const filtered = filterJson(baseObj, searchTerm);
    
    return filtered ? JSON.stringify(filtered, null, 2) : "// No matches found";
  }, [selectedData, isNaturalized, searchTerm]);

  // Truncate logic for rendering performance
  const isTruncated = !showFullJson && rawJson.length > TRUNCATION_THRESHOLD;
  const jsonText = isTruncated ? rawJson.slice(0, PREVIEW_LENGTH) + `\n\n... [TRUNCATED] ...\n// Note: This file is very large (${(rawJson.length / 1024).toFixed(1)} KB).\n// Click "Show Full Metadata" below to render the entire file.` : rawJson;

  // Reset showFullJson when selection changes
  useMemo(() => setShowFullJson(false), [selectedFileIndex, isNaturalized]);

  const onDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files.length > 0) {
      handleFileUploads(e.dataTransfer.files);
    }
  };

  const onDragOver = (e) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const onDragLeave = () => {
    setIsDragging(false);
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(jsonText).then(() => {
      setCopySuccess(true);
      setTimeout(() => setCopySuccess(false), 2000);
    });
  };

  const downloadJson = () => {
    if (!selectedData) return;
    const suffix = isNaturalized ? "_naturalized" : "_raw";
    const blob = new Blob([jsonText], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = selectedData.name.replace(".dcm", "") + suffix + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const clearData = () => {
    setFilesData([]);
    setSelectedFileIndex(-1);
    setSearchTerm("");
  };

  const groups = useMemo(() => {
    const studyMap = {};
    filesData.forEach((file, index) => {
      // Skip files that failed to parse to keep the library clean
      if (file.error) return;

      const studyUid = file.studyUid || "Unknown Study";
      const seriesUid = file.seriesUid || "Unknown Series";
      
      if (!studyMap[studyUid]) {
        studyMap[studyUid] = { uid: studyUid, series: {} };
      }
      if (!studyMap[studyUid].series[seriesUid]) {
        studyMap[studyUid].series[seriesUid] = { uid: seriesUid, files: [] };
      }
      studyMap[studyUid].series[seriesUid].files.push({ ...file, index });
    });
    return Object.values(studyMap).map(s => ({
      ...s,
      series: Object.values(s.series)
    }));
  }, [filesData]);

  return (
    <div className="h-screen bg-slate-950 flex flex-col items-center justify-start p-6 md:p-8 relative overflow-hidden font-sans">
      {/* Background Orbs */}
      <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-indigo-500/10 blur-[120px] rounded-full" />
      <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-purple-500/10 blur-[120px] rounded-full" />

      {/* Header */}
      <header className={cn(
        "max-w-4xl w-full text-center shrink-0 relative z-10 transition-all duration-700",
        filesData.length > 0 ? "mb-4 -mt-2" : "mb-8 animate-fade-in-down"
      )}>
        <div className="inline-flex items-center gap-4 px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[10px] font-bold text-indigo-400 mb-4 uppercase tracking-[0.2em]">
            <div className="flex items-center gap-1.5 border-r border-white/10 pr-4">
              <Activity className="w-3 h-3" />
              DICOM Standard Tooling
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Engine: dcmjs
            </div>
        </div>
        
        <h1 className={cn(
          "font-black tracking-tight bg-clip-text text-transparent bg-gradient-to-br from-white via-white to-white/40 transition-all",
          filesData.length > 0 ? "text-xl md:text-2xl mb-1" : "text-4xl md:text-6xl mb-4"
        )}>
          DICOM to <span className="text-indigo-400">JSON</span>
        </h1>

        {!filesData.length && (
          <p className="text-slate-400 text-lg md:text-xl max-w-2xl mx-auto font-light leading-relaxed animate-fade-in">
            Powered by <span className="text-indigo-300 font-medium italic">dcmjs</span>. Drag, drop, and toggle between <span className="text-white border-b border-indigo-500/50">Raw</span> and <span className="text-white border-b border-indigo-500/50">Naturalized</span> metadata.
          </p>
        )}
      </header>

      {/* Main Content Area */}
      <main className="w-full max-w-[1600px] z-10 flex flex-col gap-6 flex-1 min-h-0">
        
        {/* Persistent Hidden Inputs for Global Use */}
        <input 
          type="file" 
          className="hidden" 
          ref={fileInputRef} 
          multiple
          onChange={(e) => {
            if (e.target.files?.length) handleFileUploads(e.target.files);
            e.target.value = ""; // Reset for consecutive same-file selections
          }}
        />
        <input 
          type="file" 
          className="hidden" 
          ref={folderInputRef} 
          webkitdirectory="true"
          multiple
          onChange={(e) => {
            if (e.target.files?.length) handleFileUploads(e.target.files);
            e.target.value = ""; // Reset
          }}
        />

        {/* Dropzone - shown when no files or as a small area when files exist */}
        {(!filesData.length || isDragging) && (
          <div 
            className={cn(
              "group relative w-full h-[320px] rounded-3xl border-2 border-dashed transition-all duration-300 flex flex-col items-center justify-center p-8 bg-white/0 overflow-hidden shrink-0",
              isDragging 
                ? "border-indigo-500 bg-indigo-500/5 shadow-[0_0_80px_-20px_rgba(99,102,241,0.2)] z-[100]" 
                : "border-white/10 hover:border-white/20 hover:bg-white/[0.02]"
            )}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
          >
            <div className={cn(
                "absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-700 pointer-events-none",
                "bg-[radial-gradient(circle_at_50%_50%,rgba(99,102,241,0.05)_0%,transparent_70%)]"
            )} />
            
            <div className={cn(
                "p-6 rounded-2xl bg-white/5 border border-white/10 mb-6 transition-transform duration-500 shadow-2xl group/icon",
                isDragging ? "text-indigo-400 animate-bounce" : "text-slate-400"
            )}>
              {isProcessing ? <Activity className="w-12 h-12 animate-spin-slow" /> : <UploadCloud className="w-12 h-12 group-hover/icon:scale-110" />}
            </div>
            
            <h3 className="text-2xl font-semibold mb-4 text-white">
              {isDragging ? "Drop to parse all" : isProcessing ? "Processing DICOMs..." : "Drop DICOMs or Folder"}
            </h3>

            {/* Browse Options */}
            {!isProcessing && !isDragging && (
              <div className="flex items-center gap-3">
                 <button 
                  onClick={() => fileInputRef.current?.click()}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl text-xs font-bold transition-all shadow-[0_4px_20px_rgba(79,70,229,0.3)] hover:shadow-[0_8px_30px_rgba(79,70,229,0.5)]"
                 >
                    Select Files
                 </button>
                 <button 
                  onClick={() => folderInputRef.current?.click()}
                  className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 text-slate-300 rounded-xl text-xs font-bold transition-all"
                 >
                    Select Folder
                 </button>
              </div>
            )}
            
            {(!isProcessing && !isDragging) && (
              <p className="text-slate-500 text-[10px] mt-6 flex items-center gap-2 uppercase font-bold tracking-[0.1em]">
                <Dna className="w-4 h-4" /> Multi-file study/series auto-grouping
              </p>
            )}
          </div>
        )}

        {/* Browser View */}
        {filesData.length > 0 && (
          <div className="flex flex-col lg:flex-row gap-6 flex-1 min-h-0 animate-scale-up">
            
            {/* Sidebar */}
            <aside className="w-full lg:w-80 flex flex-col gap-4">
               <div className="glass rounded-2xl flex flex-col overflow-hidden border-white/5 h-full">
                  <div className="px-4 py-3 bg-white/5 border-b border-white/5 flex items-center justify-between">
                     <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400">Library</span>
                     <button onClick={clearData} className="text-[10px] text-red-400 hover:text-red-300 transition-colors uppercase font-bold tracking-tighter">Clear All</button>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2 scrollbar-thin">
                    {groups.map((study, sIdx) => (
                      <div key={study.uid} className="mb-4">
                        <div className="px-3 py-1 flex items-center gap-2 text-indigo-400 mb-1">
                          <Activity className="w-3 h-3" />
                          <span className="text-[10px] font-bold truncate max-w-[200px]" title={study.uid}>Study: {study.uid.split('.').pop()}</span>
                        </div>
                        {study.series.map((series, serIdx) => (
                          <div key={series.uid} className="ml-2 mb-2">
                            <div className="px-3 py-1 flex items-center gap-2 text-slate-500">
                              <Terminal className="w-2.5 h-2.5" />
                              <span className="text-[9px] font-medium truncate" title={series.uid}>Series: {series.uid.split('.').pop()}</span>
                            </div>
                            {series.files.map((file) => (
                              <button
                                key={file.index}
                                onClick={() => setSelectedFileIndex(file.index)}
                                className={cn(
                                  "w-full text-left px-3 py-1.5 rounded-lg text-xs transition-all flex items-center gap-2 mb-1",
                                  selectedFileIndex === file.index 
                                    ? "bg-indigo-500/20 text-indigo-200 border border-indigo-500/30" 
                                    : "text-slate-400 hover:bg-white/5"
                                )}
                              >
                                <FileJson className="w-3.5 h-3.5 opacity-50" />
                                <span className="truncate">{file.name}</span>
                              </button>
                            ))}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  <div className="p-4 bg-white/5 border-t border-white/5 grid grid-cols-2 gap-2">
                      <button 
                        onClick={() => fileInputRef.current?.click()}
                        className="py-2 bg-white/5 hover:bg-white/10 rounded-xl text-[10px] font-bold text-slate-300 border border-white/10 transition-all flex items-center justify-center gap-1.5"
                      >
                         <UploadCloud className="w-3 h-3" /> Files
                      </button>
                      <button 
                        onClick={() => folderInputRef.current?.click()}
                        className="py-2 bg-white/5 hover:bg-white/10 rounded-xl text-[10px] font-bold text-slate-300 border border-white/10 transition-all flex items-center justify-center gap-1.5"
                      >
                         <UploadCloud className="w-3 h-3" /> Folder
                      </button>
                  </div>
               </div>
            </aside>

            {/* Viewer */}
            <div className="flex-1 flex flex-col gap-4">
              <div className="glass rounded-3xl overflow-hidden shadow-2xl flex flex-col border-white/5 flex-1 relative">
                
                {/* Result Toolbar */}
                <div className="flex items-center justify-between px-6 py-4 bg-white/[0.03] border-b border-white/[0.08]">
                  <div className="flex items-center gap-3 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="w-3 h-3 rounded-full bg-red-400 border border-red-500/20" />
                      <div className="w-3 h-3 rounded-full bg-amber-400 border border-amber-500/20" />
                      <div className="w-3 h-3 rounded-full bg-emerald-400 border border-emerald-500/20" />
                    </div>

                    <div className="hidden sm:flex items-center gap-1.5 truncate text-slate-500 font-mono text-[10px] uppercase tracking-widest border-r border-white/10 pr-4 ml-2 shrink-0">
                      <Terminal className="w-4 h-4" />
                      <span className="truncate max-w-[100px]">{selectedData?.name}</span>
                    </div>

                    {/* Search Bar */}
                    <div className="flex-1 relative group max-w-sm ml-2">
                       <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 group-focus-within:text-indigo-400 transition-colors" />
                       <input 
                        type="text"
                        placeholder="Search keys or values..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full bg-white/5 border border-white/10 rounded-xl py-1.5 pl-9 pr-8 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-indigo-500/50 focus:bg-white/10 transition-all"
                       />
                       {searchTerm && (
                         <button 
                          onClick={() => setSearchTerm("")}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1 hover:bg-white/10 rounded-md transition-colors"
                         >
                            <X className="w-3 h-3 text-slate-500 hover:text-white" />
                         </button>
                       )}
                    </div>
                  </div>
                  
                  <div className="flex items-center gap-3">
                    {!jsonText.includes("Error") && selectedData && (
                      <div className="hidden md:flex items-center gap-2 pr-4 border-r border-white/10 mr-2">
                        <span className={cn("text-[10px] font-bold uppercase tracking-wider transition-colors", !isNaturalized ? "text-indigo-400" : "text-slate-500")}>Raw</span>
                        <button 
                          onClick={() => setIsNaturalized(!isNaturalized)}
                          className="relative w-10 h-5 rounded-full bg-white/10 p-1 flex items-center transition-all duration-300 shrink-0"
                        >
                          <div className={cn(
                            "w-3 h-3 rounded-full bg-indigo-500 shadow-[0_0_10px_rgba(99,102,241,0.5)] transition-all duration-300 transform",
                            isNaturalized ? "translate-x-5" : "translate-x-0"
                          )} />
                        </button>
                        <div className="flex flex-col items-center">
                          <span className={cn("text-[10px] font-bold uppercase tracking-wider transition-colors", isNaturalized ? "text-indigo-400" : "text-slate-500")}>Naturalized</span>
                          <span className="text-[7px] text-slate-600 font-bold uppercase leading-none mt-0.5">PS 3.18 Standard</span>
                        </div>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <button 
                        onClick={copyToClipboard}
                        disabled={!selectedData}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 transition-colors text-xs font-medium text-slate-300 disabled:opacity-30"
                      >
                        {copySuccess ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        <span className="hidden sm:inline">{copySuccess ? "Copied!" : "Copy"}</span>
                      </button>
                      <button 
                        onClick={downloadJson}
                        disabled={!selectedData}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 transition-colors text-xs font-medium text-white shadow-[0_0_20px_rgba(79,70,229,0.3)] disabled:opacity-30"
                      >
                        <Download className="w-4 h-4" />
                        <span className="hidden sm:inline">Download</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Code viewport */}
                <div className="flex-1 relative overflow-hidden flex flex-col">
                   <div className="flex-1 overflow-auto p-6 scrollbar-thin scroll-smooth">
                      <pre className="font-mono text-xs md:text-sm leading-relaxed text-indigo-100 selection:bg-indigo-500 selection:text-white">
                        {jsonText || (
                          <div className="h-full flex items-center justify-center text-slate-600 italic">
                             Select a file from the sidebar to view metadata
                          </div>
                        )}
                      </pre>
                      
                      {isTruncated && (
                        <div className="sticky bottom-0 left-0 right-0 p-8 bg-gradient-to-t from-slate-950 via-slate-950/90 to-transparent flex justify-center">
                           <button 
                            onClick={() => setShowFullJson(true)}
                            className="px-6 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-2xl text-xs font-black shadow-[0_10px_40px_rgba(79,70,229,0.4)] transition-all transform hover:scale-105"
                           >
                              Show Full Metadata ({(rawJson.length / 1024).toFixed(1)} KB)
                           </button>
                        </div>
                      )}
                   </div>
                  
                  {selectedData?.error && (
                     <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/90 gap-4">
                        <FileWarning className="w-12 h-12 text-red-400" />
                        <p className="text-red-200 font-medium">Failed to process: {selectedData.name}</p>
                     </div>
                  )}
                </div>

                {/* Selected File Stats Bar */}
                {selectedData && !selectedData.error && (
                  <div className="px-6 py-3 bg-white/[0.02] border-t border-white/5 flex items-center gap-6 overflow-x-auto scrollbar-none shrink-0">
                      <div className="flex flex-col">
                        <span className="text-[8px] uppercase font-bold text-slate-500 tracking-tighter">Study Instance UID</span>
                        <span className="text-[10px] text-indigo-300 truncate max-w-[200px]">{selectedData.studyUid}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[8px] uppercase font-bold text-slate-500 tracking-tighter">SOP Class</span>
                        <span className="text-[10px] text-slate-300 truncate max-w-[150px]">{selectedData.naturalized?.SOPClassUID || 'N/A'}</span>
                      </div>
                      <div className="ml-auto flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[10px] font-bold border border-emerald-500/20">Success</span>
                      </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer Info */}
      <footer className="mt-4 py-4 text-slate-600 text-[10px] uppercase font-bold tracking-[0.2em] relative z-10 text-center flex flex-col gap-1 shrink-0">
        <div className="mb-2">
          Made with ❤️ by <a href="https://eldhose.org" target="_blank" rel="noopener noreferrer" className="text-white hover:text-indigo-400 border-b border-indigo-500/20 hover:border-indigo-400 transition-all">eldhose.org</a>
        </div>
        <div>Edge processed via <span className="text-white font-mono">DCMJS</span> library</div>
        <div>Supports Raw Tag & Naturalized Metadata (PS 3.18) schemas</div>
        <div className="opacity-40 tracking-[0.4em]">Privacy First • Zero Cloud dependency</div>
      </footer>
    </div>
  );
}
