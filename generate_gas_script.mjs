import fs from 'fs/promises';
import path from 'path';

async function generate() {
  const dataRaw = await fs.readFile('form_data.json', 'utf8');
  const data = JSON.parse(dataRaw);
  
  const gasDir = path.resolve('gas');
  await fs.mkdir(gasDir, { recursive: true });

  const appsscriptJson = {
    "timeZone": "Asia/Jakarta",
    "dependencies": {},
    "exceptionLogging": "STACKDRIVER",
    "runtimeVersion": "V8"
  };
  await fs.writeFile(path.join(gasDir, 'appsscript.json'), JSON.stringify(appsscriptJson, null, 2));

  let code = `// Auto-generated Google Apps Script to recreate the form
function createForm() {
  var form = FormApp.create(${JSON.stringify(data.title || 'Untitled Form')});
  form.setDescription(${JSON.stringify(data.introText || '')});
`;

  // Process pages and items
  for (let i = 0; i < data.pages.length; i++) {
    const page = data.pages[i];
    
    // Add page break if it's not the first page
    if (i > 0) {
      code += `\n  var pb = form.addPageBreakItem();\n`;
      if (page.title) code += `  pb.setTitle(${JSON.stringify(page.title)});\n`;
      if (page.description) code += `  pb.setHelpText(${JSON.stringify(page.description)});\n`;
    }

    for (const item of page.items) {
      if (item.kind === 'question') {
        let addMethod = '';
        if (item.questionType === 'short_text') addMethod = 'addTextItem';
        else if (item.questionType === 'paragraph') addMethod = 'addParagraphTextItem';
        else if (item.questionType === 'multiple_choice') addMethod = 'addMultipleChoiceItem';
        else if (item.questionType === 'checkboxes') addMethod = 'addCheckboxItem';
        else if (item.questionType === 'dropdown') addMethod = 'addListItem';
        else if (item.questionType === 'linear_scale') addMethod = 'addScaleItem';
        
        if (addMethod) {
          code += `\n  var q = form.${addMethod}();\n`;
          if (item.title) code += `  q.setTitle(${JSON.stringify(item.title)});\n`;
          if (item.description) code += `  q.setHelpText(${JSON.stringify(item.description)});\n`;
          if (item.required) code += `  q.setRequired(true);\n`;
          
          if (['multiple_choice', 'checkboxes', 'dropdown'].includes(item.questionType) && item.options) {
            const choices = item.options.filter(o => !o.isOther).map(o => o.label);
            code += `  q.setChoiceValues(${JSON.stringify(choices)});\n`;
            if (item.hasOtherOption && item.questionType !== 'dropdown') {
               code += `  q.showOtherOption(true);\n`;
            }
          }
          
          if (item.questionType === 'linear_scale' && item.scale && item.scale.values && item.scale.values.length > 0) {
             const lower = item.scale.values[0];
             const upper = item.scale.values[item.scale.values.length - 1];
             code += `  q.setBounds(${lower}, ${upper});\n`;
             if (item.scale.leftLabel || item.scale.rightLabel) {
                 code += `  q.setLabels(${JSON.stringify(item.scale.leftLabel || '')}, ${JSON.stringify(item.scale.rightLabel || '')});\n`;
             }
          }
        }
      } else if (item.kind === 'section_break') {
        code += `\n  var s = form.addPageBreakItem();\n`;
        if (item.title) code += `  s.setTitle(${JSON.stringify(item.title)});\n`;
        if (item.description) code += `  s.setHelpText(${JSON.stringify(item.description)});\n`;
      } else if (item.kind === 'content_block') {
        code += `\n  var s = form.addSectionHeaderItem();\n`;
        if (item.title) code += `  s.setTitle(${JSON.stringify(item.title)});\n`;
        if (item.description) code += `  s.setHelpText(${JSON.stringify(item.description)});\n`;
      } else if (item.kind === 'image') {
        if (item.downloadedFile) {
          try {
             const imgPath = path.resolve(item.downloadedFile);
             const imgBuffer = await fs.readFile(imgPath);
             const b64 = imgBuffer.toString('base64');
             const contentType = item.contentType || 'image/png';
             const imgTitle = item.title || item.imageId || 'Image';
             
             code += `\n  var imgBlob = Utilities.newBlob(Utilities.base64Decode("${b64}"), "${contentType}", "${imgTitle}");\n`;
             code += `  var imgItem = form.addImageItem().setImage(imgBlob);\n`;
             if (item.title) code += `  imgItem.setTitle(${JSON.stringify(item.title)});\n`;
             if (item.description) code += `  imgItem.setHelpText(${JSON.stringify(item.description)});\n`;
             // Google forms usually centers images by default if they are block images, but left is safer fallback
             code += `  imgItem.setAlignment(FormApp.Alignment.LEFT);\n`;
          } catch (e) {
             console.error('Failed to read image:', item.downloadedFile, e);
          }
        }
      }
    }
  }

  code += `\n  Logger.log('Form created: ' + form.getEditUrl());\n}\n`;
  
  await fs.writeFile(path.join(gasDir, 'Code.js'), code);
  console.log('Generated gas/Code.js and gas/appsscript.json');
}

generate().catch(console.error);
